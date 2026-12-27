using System.Net;
using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Repositories.Data;
using Chi.TradeLog.Repositories.Journal;
using Chi.TradeLog.Tests.TestAuth;
using Dapper;
using FluentAssertions;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Npgsql;
using Xunit;

namespace Chi.TradeLog.Tests.Integration;

/// <summary>
/// 「刪帳戶不得留下懸掛交易」的端到端測試（**需要真實 PostgreSQL**）。
/// <para>
/// 這個切片有兩道防線，兩道都要驗，而且要用不同的手法驗：
/// </para>
/// <list type="number">
///   <item>
///     <b>Service 前置檢查</b>（主要防線）：帳戶／平台底下還有交易時回 409。
///     必須打真實的 HTTP 端點，因為正確性同時分佈在 SQL（查詢有沒有帶 <c>user_id</c>）、
///     Service 的閘門與 Controller 的狀態碼對應上。而且**每一條都直接查資料庫**確認
///     「被擋下」不是「擋下了但還是刪掉了」。
///   </item>
///   <item>
///     <b><c>fk_trades_account</c> 外鍵</b>（資料庫層兜底，Migration 0027）：
///     繞過所有應用程式碼、直接下 SQL 寫入不存在或屬於他人的 <c>(user_id, account_id)</c>，
///     必須被資料庫擋下。用 Service 測不出這件事——Service 本來就不會產生那種寫入。
///   </item>
/// </list>
/// <para>
/// 執行方式（docker compose 的 postgres 已啟動，且 migration 已套用到該資料庫）：
/// <c>$env:TRADELOG_TEST_DB="Host=localhost;Port=5432;Database=chitradelog;Username=postgres;Password=postgres"; dotnet test</c>
/// 測試自建並清掉自己的資料（使用者 email 前綴 <c>fk-itest-</c>），不動既有 seed。
/// </para>
/// </summary>
public class TradeAccountForeignKeyTests : IDisposable
{
    private const string ConnectionStringVariable = RequiresTestDatabaseFactAttribute.ConnectionStringVariable;

    /// <summary>PostgreSQL 的外鍵違反 SQLSTATE。</summary>
    private const string ForeignKeyViolation = "23503";

    private SettingsApiFactory? _apiFactory;

    public TradeAccountForeignKeyTests()
    {
        SqlMapper.AddTypeHandler(new DateOnlyTypeHandler());
    }

    /// <summary>
    /// 釋放測試期間建立的應用程式實例（僅在真的跑過測試時才會有）。
    /// </summary>
    public void Dispose()
    {
        _apiFactory?.Dispose();
        GC.SuppressFinalize(this);
    }

    // ---------------------------------------------------------------------
    // 防線一：Service 前置檢查（HTTP 端點）
    // ---------------------------------------------------------------------

    /// <summary>
    /// F13：刪除**底下還有交易**的帳戶 → 409，且帳戶與交易一列都沒少。
    /// <para>
    /// 回歸案例描述原本的行為。刪掉帳戶後，底下的交易與日記全部變成 UI 永遠查不到的懸掛資料。
    /// mutation 驗證：拿掉 <c>SettingsService.DeleteAccountAsync</c> 的交易檢查，這條會變紅
    /// （狀態碼變 204，且 accounts 少一列）。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task Rejects_DeletingAccountWithTrades_AndLeavesEverythingIntact()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        try
        {
            mine = await SeedAsync(db);
            var tradeId = await InsertTradeAsync(db, mine.UserId, mine.AccountId, "MNQ", new DateOnly(2026, 7, 20));

            var response = await DeleteAsync(mine.UserId, $"/api/settings/accounts/{mine.AccountId}");

            response.StatusCode.Should().Be(HttpStatusCode.Conflict);
            (await response.Content.ReadAsStringAsync()).Should().Contain("交易紀錄");
            (await CountAccountsAsync(db, mine.UserId, mine.AccountId)).Should().Be(
                1, "被擋下的刪除不得留下任何寫入");
            (await TradeExistsAsync(db, tradeId)).Should().BeTrue("交易也不得被連帶刪掉");
        }
        finally
        {
            await CleanupAsync(db, mine);
        }
    }

    /// <summary>
    /// 沒有交易（也沒有資金流水）的帳戶 → 204，帳戶真的從資料庫消失。
    /// <para>
    /// 沒有這一條，「所有刪除一律回 409」也會讓上一條通過。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task DeletesAccount_WhenItHasNoTrades()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        try
        {
            mine = await SeedAsync(db);

            var response = await DeleteAsync(mine.UserId, $"/api/settings/accounts/{mine.AccountId}");

            response.StatusCode.Should().Be(HttpStatusCode.NoContent);
            (await CountAccountsAsync(db, mine.UserId, mine.AccountId)).Should().Be(0);
        }
        finally
        {
            await CleanupAsync(db, mine);
        }
    }

    /// <summary>
    /// 多租戶：**別人**的帳戶底下有交易，不得害我刪不掉自己的（同名）帳戶。
    /// <para>
    /// <b>這裡只驗得到一半，另一半在資料庫層</b>：<c>accounts.id</c> 是全域唯一 PK，
    /// 所以「兩位使用者各有一個 id 相同的帳戶」根本插不進去，
    /// 「user A 的帳戶 id 底下掛著 user B 的交易」這個形狀在 Migration 0027 之後
    /// 更被 <c>fk_trades_account</c> 直接擋死（見
    /// <see cref="ForeignKey_Rejects_TradeOnAnotherUsersAccount"/>）。
    /// 因此這裡構造的是可構造的等價形狀：兩位使用者各有自己的帳戶，只有對方那個有交易；
    /// 若刪除檢查漏帶 <c>user_id</c>，它會看到別人的交易而誤擋。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task DeletesOwnEmptyAccount_EvenWhenAnotherUserHasTrades()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        Fixture? theirs = null;
        try
        {
            mine = await SeedAsync(db);
            theirs = await SeedAsync(db);
            await InsertTradeAsync(db, theirs.UserId, theirs.AccountId, "MNQ", new DateOnly(2026, 7, 20));

            var response = await DeleteAsync(mine.UserId, $"/api/settings/accounts/{mine.AccountId}");

            response.StatusCode.Should().Be(HttpStatusCode.NoContent, "別人的交易不該擋住我刪自己的空帳戶");
            (await CountAccountsAsync(db, mine.UserId, mine.AccountId)).Should().Be(0);
            (await CountAccountsAsync(db, theirs.UserId, theirs.AccountId)).Should().Be(
                1, "更不得順手刪掉別人的帳戶");
        }
        finally
        {
            await CleanupAsync(db, mine);
            await CleanupAsync(db, theirs);
        }
    }

    /// <summary>
    /// 刪**平台**時，底下帳戶還有交易 → 409，平台／帳戶／交易全數不動。
    /// <para>
    /// 這條擋的不只是資料遺失，還有 500：<c>platforms→accounts</c> 是 CASCADE，
    /// 而 <c>fk_trades_account</c> 是 <c>DEFERRABLE INITIALLY DEFERRED</c>——
    /// 若放行，帳戶被 CASCADE 掉、交易懸空，外鍵在語句結束時才爆，
    /// 使用者看到的是伺服器錯誤而不是「請先刪交易」。
    /// mutation 驗證：拿掉 <c>DeletePlatformAsync</c> 的交易檢查，這條會變紅
    /// （實測回應變成 500）。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task Rejects_DeletingPlatformWhoseAccountsHaveTrades()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        try
        {
            mine = await SeedAsync(db);
            var tradeId = await InsertTradeAsync(db, mine.UserId, mine.AccountId, "MES", new DateOnly(2026, 7, 20));

            var response = await DeleteAsync(mine.UserId, $"/api/settings/platforms/{mine.PlatformId}");

            response.StatusCode.Should().Be(HttpStatusCode.Conflict);
            (await response.Content.ReadAsStringAsync()).Should().Contain("交易紀錄");
            (await CountAccountsAsync(db, mine.UserId, mine.AccountId)).Should().Be(1);
            (await TradeExistsAsync(db, tradeId)).Should().BeTrue();
        }
        finally
        {
            await CleanupAsync(db, mine);
        }
    }

    // ---------------------------------------------------------------------
    // 日記的連帶刪除（兩道閘門放行之後）
    // ---------------------------------------------------------------------

    /// <summary>
    /// 無交易帳戶上寫過的日記，隨帳戶一起被刪掉——刪完不得留下任何懸掛日記。
    /// <para>
    /// <b>這個形狀為什麼構造得出來</b>：舊日記端點（<c>PUT /api/journal</c>，已於 S3 移除）只驗帳戶歸屬，
    /// **不要求該鍵有交易**，所以凍結表 <c>journal_entries</c> 裡可能有完全沒有交易的帳戶的歷史日記。此時刪帳戶的兩道閘門
    /// （流水／交易）都會放行，若不連帶刪日記，那則日記就永遠留在資料庫且 UI 不可達——
    /// 這正是 verifier 提出的反例。
    /// </para>
    /// <para>
    /// mutation 驗證：拿掉 <c>SettingsRepository.DeleteAccountWithJournalsAsync</c> 的
    /// 日記 DELETE，這條會變紅（帳戶刪掉了，日記還在）。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task DeletesJournalsOfAccount_WhenAccountHasNoTrades()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        try
        {
            mine = await SeedAsync(db);
            // 刻意不插交易：日記存在、交易不存在，正是兩道閘門都放行的形狀。
            await InsertJournalAsync(db, mine.UserId, mine.AccountId, "MNQ", new DateOnly(2026, 7, 20));
            // Migration 0029 起：對不到交易的舊日記另有一份 legacy 副本，同樣要隨帳戶收走（計畫 F4c）。
            await BackfillAsync(db, mine.UserId);
            (await CountLegacyAsync(db, mine.UserId)).Should().Be(1, "前置：確實有 legacy 副本");

            var response = await DeleteAsync(mine.UserId, $"/api/settings/accounts/{mine.AccountId}");

            response.StatusCode.Should().Be(HttpStatusCode.NoContent);
            (await CountAccountsAsync(db, mine.UserId, mine.AccountId)).Should().Be(0);
            (await CountJournalsAsync(db, mine.UserId)).Should().Be(
                0, "帳戶沒了，日記留著就是 UI 永遠看不到也刪不掉的垃圾");
            (await CountDanglingJournalsAsync(db, mine.UserId)).Should().Be(0);
            (await CountLegacyAsync(db, mine.UserId)).Should().Be(0, "legacy 副本無外鍵，必須由刪帳戶路徑一併刪除");
        }
        finally
        {
            await CleanupAsync(db, mine);
        }
    }

    /// <summary>
    /// 多租戶鐵律：刪我的帳戶時，另一位使用者持有**字面完全相同** <c>account_id</c> 的日記
    /// 不得被刪。
    /// <para>
    /// 資料形狀沿用 <see cref="TradeDeleteJournalLinkageTests"/> 的作法：<c>journal_entries</c>
    /// 對 <c>accounts</c> 沒有外鍵，所以插得進「別人的 user_id ＋ 我的 account_id」。
    /// 這是唯一能驗出「連帶刪除的 SQL 少帶 user_id」的形狀——各自用不同 account_id 時，
    /// 帳戶條件會先把對方濾掉，租戶條件壞掉也測不出來。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task NeverDeletesAnotherUsersJournal_WhenDeletingMyAccount()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        Fixture? theirs = null;
        try
        {
            mine = await SeedAsync(db);
            theirs = await SeedAsync(db);
            await InsertJournalAsync(db, mine.UserId, mine.AccountId, "MNQ", new DateOnly(2026, 7, 20));
            await InsertJournalAsync(db, theirs.UserId, mine.AccountId, "MNQ", new DateOnly(2026, 7, 20));
            await BackfillAsync(db, mine.UserId, theirs.UserId);

            var response = await DeleteAsync(mine.UserId, $"/api/settings/accounts/{mine.AccountId}");

            response.StatusCode.Should().Be(HttpStatusCode.NoContent);
            (await CountJournalsAsync(db, mine.UserId)).Should().Be(0, "我自己的那則該被收走");
            (await CountJournalsAsync(db, theirs.UserId)).Should().Be(
                1, "另一位使用者的同字面日記絕不能被刪");
            (await CountLegacyAsync(db, mine.UserId)).Should().Be(0, "我的 legacy 副本該被收走");
            (await CountLegacyAsync(db, theirs.UserId)).Should().Be(
                1, "另一位使用者掛在我 account_id 上的 legacy 副本絕不能被刪");
        }
        finally
        {
            await CleanupAsync(db, mine);
            await CleanupAsync(db, theirs);
        }
    }

    /// <summary>
    /// 刪平台時，底下**每一個**帳戶的日記都要被收走（不只第一個），且不碰別人的。
    /// <para>
    /// mutation 驗證：把 <c>DeletePlatformWithJournalsAsync</c> 的日記刪除移到刪平台**之後**，
    /// 這條會變紅——平台一刪，<c>accounts</c> 就被 CASCADE 帶走，子查詢再也找不到那些 account_id。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task DeletesJournalsOfEveryAccountUnderPlatform_WhenPlatformIsDeleted()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        Fixture? theirs = null;
        try
        {
            mine = await SeedAsync(db);
            theirs = await SeedAsync(db);
            var secondAccount = await InsertAccountOnSamePlatformAsync(db, mine.UserId, mine.PlatformId);
            await InsertJournalAsync(db, mine.UserId, mine.AccountId, "MNQ", new DateOnly(2026, 7, 20));
            await InsertJournalAsync(db, mine.UserId, secondAccount, "MES", new DateOnly(2026, 7, 21));
            await InsertJournalAsync(db, theirs.UserId, mine.AccountId, "MNQ", new DateOnly(2026, 7, 20));
            await BackfillAsync(db, mine.UserId, theirs.UserId);
            (await CountLegacyAsync(db, mine.UserId)).Should().Be(2, "前置：兩個帳戶各一份 legacy 副本");

            var response = await DeleteAsync(mine.UserId, $"/api/settings/platforms/{mine.PlatformId}");

            response.StatusCode.Should().Be(HttpStatusCode.NoContent);
            (await CountJournalsAsync(db, mine.UserId)).Should().Be(
                0, "平台底下兩個帳戶的日記都要收走，不只第一個");
            (await CountJournalsAsync(db, theirs.UserId)).Should().Be(1);
            (await CountDanglingJournalsAsync(db, mine.UserId)).Should().Be(0);
            (await CountLegacyAsync(db, mine.UserId)).Should().Be(
                0, "平台底下兩個帳戶的 legacy 副本都要收走（必須在刪平台之前刪，否則子查詢找不到帳戶）");
            (await CountLegacyAsync(db, theirs.UserId)).Should().Be(1);
        }
        finally
        {
            await CleanupAsync(db, mine);
            await CleanupAsync(db, theirs);
        }
    }

    /// <summary>
    /// 被 409 擋下的刪除**不得**動到日記——連帶刪除只能發生在真的刪掉帳戶時。
    /// <para>
    /// 沒有這一條，「無條件先刪日記再看要不要刪帳戶」也會讓前面幾條通過，
    /// 而那會在使用者只是想刪一個還有交易的帳戶時，把他的日記靜默刪光。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task KeepsJournals_WhenAccountDeleteIsRejectedByTradeGuard()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        try
        {
            mine = await SeedAsync(db);
            var date = new DateOnly(2026, 7, 20);
            await InsertTradeAsync(db, mine.UserId, mine.AccountId, "MNQ", date);
            await InsertJournalAsync(db, mine.UserId, mine.AccountId, "MNQ", date);

            var response = await DeleteAsync(mine.UserId, $"/api/settings/accounts/{mine.AccountId}");

            response.StatusCode.Should().Be(HttpStatusCode.Conflict);
            (await CountJournalsAsync(db, mine.UserId)).Should().Be(
                1, "刪除被擋下時，日記一則都不得少");
        }
        finally
        {
            await CleanupAsync(db, mine);
        }
    }

    /// <summary>
    /// 刪一個**我沒有**的帳戶 id → 404，而且我自己掛在那個 id 上的日記不得被刪。
    /// <para>
    /// <b>這條為什麼要用這個看起來很怪的資料形狀</b>：Repository 裡日記的 DELETE 排在帳戶的
    /// DELETE **之前**，所以「找不到帳戶就 Rollback」那一段是唯一擋住「404 卻已經刪了資料」的東西。
    /// 但租戶條件（<c>user_id = @userId</c>）會先把別人的日記濾掉，因此拿別人的日記當受害者
    /// **驗不到 Rollback**——那種寫法把 Commit 換成 Rollback 也照樣綠（實測過，mutation 存活）。
    /// 要真的考驗 Rollback，受害者必須是「日記刪得到、帳戶刪不到」的那一列：
    /// 也就是**我自己**的日記，掛在一個不屬於我的 account_id 上。
    /// </para>
    /// <para>
    /// 這種列插得進去是因為 <c>journal_entries</c> 對 <c>accounts</c> 沒有外鍵
    /// （見 <c>TradeDeleteJournalLinkageTests</c> 的同款說明）。
    /// mutation 驗證（實測過）：把該分支的 <c>RollbackAsync</c> 改成 <c>CommitAsync</c>，
    /// 這條變紅——回應仍是無害的 404，日記卻已經被靜默刪掉。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task NeverDeletesJournals_WhenAccountDeleteFindsNothing()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        Fixture? theirs = null;
        try
        {
            mine = await SeedAsync(db);
            theirs = await SeedAsync(db);
            // 我的日記，掛在別人的 account_id 上：日記的 DELETE 會命中它（user_id 是我），
            // 但帳戶的 DELETE 找不到任何列（那個帳戶不是我的）。
            await InsertJournalAsync(db, mine.UserId, theirs.AccountId, "MNQ", new DateOnly(2026, 7, 20));
            await InsertJournalAsync(db, theirs.UserId, theirs.AccountId, "MNQ", new DateOnly(2026, 7, 20));
            await BackfillAsync(db, mine.UserId, theirs.UserId);

            var response = await DeleteAsync(mine.UserId, $"/api/settings/accounts/{theirs.AccountId}");

            response.StatusCode.Should().Be(HttpStatusCode.NotFound);
            (await CountAccountsAsync(db, theirs.UserId, theirs.AccountId)).Should().Be(1);
            (await CountJournalsAsync(db, mine.UserId)).Should().Be(
                1, "回 404 就代表什麼都沒刪成——不得靜默刪掉日記");
            (await CountJournalsAsync(db, theirs.UserId)).Should().Be(
                1, "別人的日記更不該被碰");
            // legacy 的 DELETE 同樣排在帳戶 DELETE 之前、同樣會命中「我的 legacy 掛在別人的 account_id」；
            // 擋住它的只有 Rollback。
            (await CountLegacyAsync(db, mine.UserId)).Should().Be(1, "回 404 時 legacy 副本也不得被靜默刪掉");
            (await CountLegacyAsync(db, theirs.UserId)).Should().Be(1);
        }
        finally
        {
            await CleanupAsync(db, mine);
            await CleanupAsync(db, theirs);
        }
    }

    // ---------------------------------------------------------------------
    // 防線二：fk_trades_account 外鍵（繞過應用程式碼，直接下 SQL）
    // ---------------------------------------------------------------------

    /// <summary>
    /// 直接 INSERT 一筆指向**不存在帳戶**的交易 → 外鍵違反（23503）。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task ForeignKey_Rejects_TradeOnUnknownAccount()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        try
        {
            mine = await SeedAsync(db);

            var act = async () => await InsertTradeAsync(
                db, mine.UserId, "no-such-account-id", "MNQ", new DateOnly(2026, 7, 20));

            (await act.Should().ThrowAsync<PostgresException>())
                .Which.SqlState.Should().Be(ForeignKeyViolation);
        }
        finally
        {
            await CleanupAsync(db, mine);
        }
    }

    /// <summary>
    /// 直接 INSERT 一筆掛在**他人帳戶**上的交易 → 外鍵違反（23503）。
    /// <para>
    /// 這是租戶綁定的資料庫層兜底：外鍵比對的是 <c>(user_id, account_id)</c> 這一對，
    /// 只對得上 <c>account_id</c> 不算數。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task ForeignKey_Rejects_TradeOnAnotherUsersAccount()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        Fixture? theirs = null;
        try
        {
            mine = await SeedAsync(db);
            theirs = await SeedAsync(db);

            // 我的 user_id ＋ 別人的 account_id：account_id 本身真實存在，但不是我的。
            var act = async () => await InsertTradeAsync(
                db, mine.UserId, theirs.AccountId, "MNQ", new DateOnly(2026, 7, 20));

            (await act.Should().ThrowAsync<PostgresException>())
                .Which.SqlState.Should().Be(ForeignKeyViolation);
        }
        finally
        {
            await CleanupAsync(db, mine);
            await CleanupAsync(db, theirs);
        }
    }

    /// <summary>
    /// 直接 UPDATE 既有交易的 <c>account_id</c> 到他人帳戶 → 外鍵違反（23503），且該列不變。
    /// <para>
    /// INSERT 過得了不代表 UPDATE 過得了（反之亦然）——外鍵在兩條路徑都要生效。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task ForeignKey_Rejects_MovingExistingTradeToAnotherUsersAccount()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        Fixture? theirs = null;
        try
        {
            mine = await SeedAsync(db);
            theirs = await SeedAsync(db);
            var tradeId = await InsertTradeAsync(db, mine.UserId, mine.AccountId, "MNQ", new DateOnly(2026, 7, 20));

            var act = async () =>
            {
                await using var connection = await db.CreateOpenConnectionAsync();
                await connection.ExecuteAsync(
                    "UPDATE trades SET account_id = @accountId WHERE id = @tradeId;",
                    new { accountId = theirs.AccountId, tradeId });
            };

            (await act.Should().ThrowAsync<PostgresException>())
                .Which.SqlState.Should().Be(ForeignKeyViolation);
            (await GetTradeAccountIdAsync(db, tradeId)).Should().Be(mine.AccountId);
        }
        finally
        {
            await CleanupAsync(db, mine);
            await CleanupAsync(db, theirs);
        }
    }

    /// <summary>
    /// 外鍵**不得**擋掉合法的連鎖刪除：刪使用者時 accounts 與 trades 同時被 CASCADE 帶走。
    /// <para>
    /// <b>這條守的是什麼、不守什麼（先前的註解在這裡說了假話，已更正）</b>：
    /// 它守的是「刪 user 這條路徑不會被 <c>fk_trades_account</c> 擋住」——若外鍵設成
    /// <c>ON DELETE RESTRICT</c>，RESTRICT 是**立即檢查**，帳戶列一被 CASCADE 刪掉就當場比對，
    /// 是否撞牆取決於 PostgreSQL 先跑 users→accounts 還是先跑 users→trades，而那個順序**沒有保證**。
    /// 所以「改成 RESTRICT 這條就會紅」是錯的：實測是綠的（trades 剛好先被帶走）。
    /// 選 NO ACTION 而非 RESTRICT 是為了不把正確性押在未定義的觸發順序上，
    /// 而這件事**本來就沒有測試能穩定守住**——如實記在這裡，不要再寫成 mutation 保證。
    /// </para>
    /// <para>
    /// <c>DEFERRABLE</c> 的部分由
    /// <see cref="ForeignKey_IsDeferred_AllowingAccountAndTradeDeletionInOneTransaction"/> 守，
    /// 那條才真的分辨得出 deferred 與否。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task ForeignKey_DoesNotBlock_CascadingUserDeletion()
    {
        var db = CreateFactory();
        var mine = await SeedAsync(db);
        var tradeId = await InsertTradeAsync(db, mine.UserId, mine.AccountId, "MNQ", new DateOnly(2026, 7, 20));

        var act = async () => await CleanupAsync(db, mine);

        await act.Should().NotThrowAsync();
        (await TradeExistsAsync(db, tradeId)).Should().BeFalse();
        (await CountAccountsAsync(db, mine.UserId, mine.AccountId)).Should().Be(0);
    }

    /// <summary>
    /// 外鍵確實是 <c>DEFERRABLE INITIALLY DEFERRED</c>：在**同一個 transaction 內**先刪帳戶、
    /// 再刪它底下的交易，最後 COMMIT，必須成功。
    /// <para>
    /// <b>為什麼需要這條</b>：<see cref="ForeignKey_DoesNotBlock_CascadingUserDeletion"/>
    /// 分辨不出 deferred 與否（單一 DELETE 語句的 CASCADE 在語句結束前就做完了，
    /// 非 deferred 的 NO ACTION 一樣會通過）。要真的驗到 deferred，必須讓「違反狀態」
    /// 橫跨**兩個語句**——這裡中間那一刻 trades 正指著已被刪除的帳戶。
    /// 非 deferred 的外鍵會在第一個語句結束時就爆；deferred 會撐到 COMMIT 才檢查，屆時已一致。
    /// </para>
    /// <para>
    /// mutation 驗證（實測過）：把約束改成
    /// <c>FOREIGN KEY (user_id, account_id) REFERENCES accounts (user_id, id)</c>（不加
    /// <c>DEFERRABLE</c>），這條變紅並擲 23503；其餘 FK 測試仍全綠。
    /// </para>
    /// <para>
    /// 這也是 Migration 0018／0027 那句「deferred 讓同一 transaction 內的連鎖刪除在結束時
    /// 檢查即可」在測試上的唯一落點——目前應用程式沒有這樣的兩段式刪除路徑，
    /// 但約束的語意由這條釘住，日後真的寫出那種 Repository 方法時不會踩雷。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task ForeignKey_IsDeferred_AllowingAccountAndTradeDeletionInOneTransaction()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        try
        {
            mine = await SeedAsync(db);
            var tradeId = await InsertTradeAsync(db, mine.UserId, mine.AccountId, "MNQ", new DateOnly(2026, 7, 20));

            await using (var connection = await db.CreateOpenConnectionAsync())
            {
                await using var transaction = await connection.BeginTransactionAsync();

                // 第一段：帳戶先走。此刻 trades 已經指向不存在的帳戶——
                // 非 deferred 的外鍵會在這一行結束時就擲 23503。
                await connection.ExecuteAsync(
                    "DELETE FROM accounts WHERE id = @accountId AND user_id = @userId;",
                    new { accountId = mine.AccountId, userId = mine.UserId }, transaction);

                // 第二段：把交易補刪掉，讓 COMMIT 當下重新一致。
                await connection.ExecuteAsync(
                    "DELETE FROM trades WHERE id = @tradeId;", new { tradeId }, transaction);

                await transaction.CommitAsync();
            }

            (await TradeExistsAsync(db, tradeId)).Should().BeFalse();
            (await CountAccountsAsync(db, mine.UserId, mine.AccountId)).Should().Be(0);
        }
        finally
        {
            await CleanupAsync(db, mine);
        }
    }

    // ---------------------------------------------------------------------
    // 基礎設施
    // ---------------------------------------------------------------------

    /// <summary>
    /// 以 <c>X-Test-User</c> 指定身分送出 DELETE 請求。
    /// </summary>
    private async Task<HttpResponseMessage> DeleteAsync(long userId, string path)
    {
        _apiFactory ??= new SettingsApiFactory();
        var client = _apiFactory.CreateClient();
        var request = new HttpRequestMessage(HttpMethod.Delete, path);
        request.Headers.Add(HeaderUserTestAuthHandler.UserHeader, userId.ToString());
        return await client.SendAsync(request);
    }

    /// <summary>
    /// 以真實資料庫為後端、以標頭指定身分的應用程式實例（repository 一律用真的）。
    /// </summary>
    private class SettingsApiFactory : WebApplicationFactory<ReferenceProgram>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            // 用 UseSetting 而非 ConfigureAppConfiguration：Program.cs 在 builder.Build() 之前就把連線字串讀成區域變數，
            // ConfigureAppConfiguration 注入的值在那之後才套用，被測 API 會落回 appsettings.json 的 chitradelog，
            // 測試資料卻寫進 TRADELOG_TEST_DB，API 找不到資料回 404（CI 自 2026-08 起因此失敗）。UseSetting 在建構階段就生效。
            builder.UseSetting(
                $"{DatabaseOptions.SectionName}:{nameof(DatabaseOptions.ConnectionString)}",
                Environment.GetEnvironmentVariable(ConnectionStringVariable));
            builder.ConfigureServices(services => services
                .AddAuthentication(HeaderUserTestAuthHandler.SchemeName)
                .AddScheme<AuthenticationSchemeOptions, HeaderUserTestAuthHandler>(
                    HeaderUserTestAuthHandler.SchemeName, _ => { }));
        }
    }

    private static IDbConnectionFactory CreateFactory()
    {
        var connectionString = Environment.GetEnvironmentVariable(ConnectionStringVariable);
        if (string.IsNullOrWhiteSpace(connectionString))
        {
            throw new InvalidOperationException($"{ConnectionStringVariable} 未設定，但測試仍被執行。");
        }

        return new NpgsqlConnectionFactory(Options.Create(new DatabaseOptions { ConnectionString = connectionString }));
    }

    private static async Task<Fixture> SeedAsync(IDbConnectionFactory factory)
    {
        var suffix = Guid.NewGuid().ToString("N")[..8];
        await using var connection = await factory.CreateOpenConnectionAsync();

        var userId = await connection.ExecuteScalarAsync<long>(
            """
            INSERT INTO users (email, password_hash, display_name, is_admin)
            VALUES (@email, 'not-a-real-hash', 'Trade FK Test', false)
            RETURNING id;
            """,
            new { email = $"fk-itest-{suffix}@example.invalid" });

        var platformId = $"fk-p-{suffix}";
        var accountId = $"fk-a-{suffix}";

        await connection.ExecuteAsync(
            "INSERT INTO platforms (user_id, id, name) VALUES (@userId, @platformId, 'Trade FK Firm');",
            new { userId, platformId });
        await connection.ExecuteAsync(
            """
            INSERT INTO accounts (user_id, id, platform_id, name, plan_size, stage, status, opened_on)
            VALUES (@userId, @accountId, @platformId, 'Trade FK Account', 50000, 'Funded', 'Active', DATE '2026-06-01');
            """,
            new { userId, accountId, platformId });

        return new Fixture(userId, platformId, accountId);
    }

    private static async Task<long> InsertTradeAsync(
        IDbConnectionFactory factory, long userId, string accountId, string symbol, DateOnly tradedOn)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<long>(
            """
            INSERT INTO trades
                (user_id, account_id, symbol, side, entry_price, exit_price, quantity, pnl, traded_on, tags)
            VALUES (@userId, @accountId, @symbol, 'Long', 100, 110, 1, 10, @tradedOn, '{}')
            RETURNING id;
            """,
            new { userId, accountId, symbol, tradedOn });
    }

    /// <summary>
    /// 在**同一個平台**底下再開一個帳戶（刪平台要驗「每一個帳戶的日記都收走」）。
    /// </summary>
    private static async Task<string> InsertAccountOnSamePlatformAsync(
        IDbConnectionFactory factory, long userId, string platformId)
    {
        var accountId = $"fk-a2-{Guid.NewGuid():N}"[..16];
        await using var connection = await factory.CreateOpenConnectionAsync();
        await connection.ExecuteAsync(
            """
            INSERT INTO accounts (user_id, id, platform_id, name, plan_size, stage, status, opened_on)
            VALUES (@userId, @accountId, @platformId, 'Trade FK Account 2', 50000, 'Funded', 'Active', DATE '2026-06-01');
            """,
            new { userId, accountId, platformId });
        return accountId;
    }

    private static async Task InsertJournalAsync(
        IDbConnectionFactory factory, long userId, string accountId, string symbol, DateOnly entryDate)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        await connection.ExecuteAsync(
            """
            INSERT INTO journal_entries (user_id, account_id, symbol, entry_date, notes, emotions, mistakes, updated_at)
            VALUES (@userId, @accountId, @symbol, @entryDate, '<p>無交易帳戶上寫的筆記</p>', '{}', '[]', now());
            """,
            new { userId, accountId, symbol, entryDate });
    }

    /// <summary>
    /// 對指定使用者跑正式的回填 SQL（與 Migration 0029 同一份）：對不到交易的舊日記產生 legacy 副本。
    /// </summary>
    private static async Task BackfillAsync(IDbConnectionFactory factory, params long[] userIds)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        TradeJournalBackfill.Run(connection, transaction: null, userIds);
    }

    private static async Task<int> CountLegacyAsync(IDbConnectionFactory factory, long userId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<int>(
            "SELECT count(*) FROM journal_entries_legacy WHERE user_id = @userId;", new { userId });
    }

    private static async Task<int> CountJournalsAsync(IDbConnectionFactory factory, long userId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<int>(
            "SELECT count(*) FROM journal_entries WHERE user_id = @userId;", new { userId });
    }

    /// <summary>
    /// **指定使用者**的懸掛日記數（該列的帳戶已不存在）——Migration 0027 清掉的就是這種列，
    /// 用來確認刪除路徑沒有再長出新的。
    /// <para>
    /// <b>為什麼以使用者為範圍而不是掃全表</b>：兩個理由。一是測試類別會平行執行，
    /// 全表計數會被別條測試的中間狀態污染而變成偶發紅。二是跨租戶陷阱列
    /// （別人的 user_id ＋ 我的 account_id）在我的帳戶被刪掉之後，**依定義就是懸掛**，
    /// 而它恰恰是那條測試要求不得被刪的列——用全表計數會把「正確地保留了別人的資料」
    /// 誤判成「留下了垃圾」。那種形狀只有測試構造得出來（已移除的舊日記端點寫入前會驗
    /// 帳戶歸屬），所以以使用者為界才問得對。
    /// </para>
    /// </summary>
    private static async Task<int> CountDanglingJournalsAsync(IDbConnectionFactory factory, long userId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<int>(
            """
            SELECT count(*) FROM journal_entries j
            WHERE j.user_id = @userId
              AND NOT EXISTS (
                  SELECT 1 FROM accounts a WHERE a.user_id = j.user_id AND a.id = j.account_id);
            """,
            new { userId });
    }

    private static async Task<bool> TradeExistsAsync(IDbConnectionFactory factory, long id)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<bool>(
            "SELECT EXISTS(SELECT 1 FROM trades WHERE id = @id);", new { id });
    }

    private static async Task<string?> GetTradeAccountIdAsync(IDbConnectionFactory factory, long id)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.QuerySingleOrDefaultAsync<string?>(
            "SELECT account_id FROM trades WHERE id = @id;", new { id });
    }

    private static async Task<int> CountAccountsAsync(IDbConnectionFactory factory, long userId, string accountId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<int>(
            "SELECT count(*) FROM accounts WHERE user_id = @userId AND id = @accountId;",
            new { userId, accountId });
    }

    private static async Task CleanupAsync(IDbConnectionFactory factory, Fixture? fixture)
    {
        if (fixture is null)
        {
            return;
        }

        await using var connection = await factory.CreateOpenConnectionAsync();
        // 刪使用者即連鎖刪除其平台／帳戶／交易／日記／每日總結。
        await connection.ExecuteAsync("DELETE FROM users WHERE id = @userId;", new { userId = fixture.UserId });
    }

    private record Fixture(long UserId, string PlatformId, string AccountId);
}
