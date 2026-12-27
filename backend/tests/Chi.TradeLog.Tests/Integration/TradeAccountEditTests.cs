using System.Net;
using System.Net.Http.Json;
using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Repositories.Data;
using Chi.TradeLog.Tests.TestAuth;
using Dapper;
using FluentAssertions;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Xunit;

namespace Chi.TradeLog.Tests.Integration;

/// <summary>
/// 「編輯交易允許改帳戶」與「編輯交易時筆記跟著交易」的端到端測試（**需要真實 PostgreSQL，且已套用 Migration 0029**）。
/// <para>
/// 逐筆交易筆記計畫 S2 起合約改變：筆記綁 <c>trade_id</c>，改帳戶／商品／日期不再搬移日記、不再回 409、
/// 回應不再帶 <c>journalMoved</c>（改寫說明見「筆記跟著交易」段落開頭）。
/// </para>
/// <para>
/// <b>為什麼一定要打真實資料庫、而且要打完整的 HTTP 端點</b>：這個切片的正確性同時分佈在
/// 三個地方——SQL（<c>account_id</c> 有沒有真的寫進 SET 清單、每段查詢有沒有帶 <c>user_id</c>）、
/// Service 的歸屬判斷、以及 Controller 的狀態碼對應。
/// 用替身測只會驗到「我寫的假 repository 照我想的方式回答」，那三件事一件也證明不了。
/// 尤其「回應說搬了、資料庫沒動」正是本切片要消滅的缺陷型態，**只斷言回應 JSON 的測試不合格**，
/// 每一條會改到資料的測試都直接查 <c>trades</c>、<c>trade_journals</c> 與 <c>journal_entries</c>。
/// </para>
/// <para>
/// 執行方式（docker compose 的 postgres 已啟動）：
/// <c>$env:TRADELOG_TEST_DB="Host=localhost;Port=5432;Database=chitradelog;Username=postgres;Password=postgres"; dotnet test</c>
/// 測試自建並清掉自己的資料（使用者 email 前綴 <c>edit-itest-</c>），不動既有 seed。
/// </para>
/// </summary>
public class TradeAccountEditTests : IDisposable
{
    private const string ConnectionStringVariable = RequiresTestDatabaseFactAttribute.ConnectionStringVariable;

    private TradeEditApiFactory? _apiFactory;

    public TradeAccountEditTests()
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
    // 帳戶歸屬（多租戶鐵律）
    // ---------------------------------------------------------------------

    /// <summary>
    /// T1：把交易搬到**別人的**帳戶 → 404，且資料庫裡那一列一個欄位都沒變。
    /// <para>
    /// 只斷言 404 不夠——「拒絕了」與「拒絕了但還是寫進去了」在回應上長得一模一樣。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task Rejects_MoveToAnotherUsersAccount_AndLeavesRowUntouched()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        Fixture? theirs = null;
        try
        {
            mine = await SeedAsync(db);
            theirs = await SeedAsync(db);
            var date = new DateOnly(2026, 7, 20);
            var tradeId = await InsertTradeAsync(db, mine.UserId, mine.AccountId, "MNQ", date);

            var response = await PutAsync(mine.UserId, tradeId, Body("MNQ", date, accountId: theirs.AccountId));

            response.StatusCode.Should().Be(HttpStatusCode.NotFound);
            var row = await GetTradeRowAsync(db, tradeId);
            row.Should().NotBeNull();
            row!.AccountId.Should().Be(mine.AccountId, "被拒絕的搬移不得留下任何寫入");
            (await CountTradesForAccountAsync(db, theirs.UserId, theirs.AccountId)).Should().Be(0);
        }
        finally
        {
            await CleanupAsync(db, mine);
            await CleanupAsync(db, theirs);
        }
    }

    /// <summary>
    /// T2：搬到**不存在的**帳戶 → 404，列不變。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task Rejects_MoveToUnknownAccount_AndLeavesRowUntouched()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        try
        {
            mine = await SeedAsync(db);
            var date = new DateOnly(2026, 7, 20);
            var tradeId = await InsertTradeAsync(db, mine.UserId, mine.AccountId, "MNQ", date);

            var response = await PutAsync(mine.UserId, tradeId, Body("MNQ", date, accountId: "no-such-account-id"));

            response.StatusCode.Should().Be(HttpStatusCode.NotFound);
            (await GetTradeRowAsync(db, tradeId))!.AccountId.Should().Be(mine.AccountId);
        }
        finally
        {
            await CleanupAsync(db, mine);
        }
    }

    /// <summary>
    /// T3（防 oracle）：「別人的帳戶」與「不存在的帳戶」必須回**逐字相同**的回應。
    /// <para>
    /// 兩者若有任何差異（狀態碼、訊息、甚至 body 長度），這個端點就成了帳戶存在性的
    /// oracle——攻擊者可以逐一試 id，從回應差異判斷哪些帳戶真的存在。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task ForeignAccount_AndUnknownAccount_ProduceIdenticalResponses()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        Fixture? theirs = null;
        try
        {
            mine = await SeedAsync(db);
            theirs = await SeedAsync(db);
            var date = new DateOnly(2026, 7, 20);
            var tradeId = await InsertTradeAsync(db, mine.UserId, mine.AccountId, "MNQ", date);

            var foreign = await PutAsync(mine.UserId, tradeId, Body("MNQ", date, accountId: theirs.AccountId));
            var unknown = await PutAsync(mine.UserId, tradeId, Body("MNQ", date, accountId: "no-such-account-id"));

            foreign.StatusCode.Should().Be(unknown.StatusCode);
            var foreignBody = await foreign.Content.ReadAsStringAsync();
            var unknownBody = await unknown.Content.ReadAsStringAsync();

            // traceId 是每個請求都不同的診斷識別碼，與「這個帳戶存不存在」無關，
            // 遮掉之後其餘內容必須逐字相同（遮蔽範圍刻意只限這一個欄位）。
            MaskTraceId(foreignBody).Should().Be(MaskTraceId(unknownBody));
            // 先確認遮蔽後仍是有內容的 404 回應，否則「兩個空字串相等」也會通過。
            MaskTraceId(foreignBody).Should().Contain("404");
            // 兩者都不得洩漏帳戶 id 本身。
            foreignBody.Should().NotContain(theirs.AccountId);
        }
        finally
        {
            await CleanupAsync(db, mine);
            await CleanupAsync(db, theirs);
        }
    }

    /// <summary>
    /// T4：編輯**別人的**交易 id → 404，且別人那一列完全沒被改。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task Rejects_EditingAnotherUsersTrade()
    {
        var db = CreateFactory();
        Fixture? owner = null;
        Fixture? attacker = null;
        try
        {
            owner = await SeedAsync(db);
            attacker = await SeedAsync(db);
            var date = new DateOnly(2026, 7, 20);
            var tradeId = await InsertTradeAsync(db, owner.UserId, owner.AccountId, "MNQ", date);

            var response = await PutAsync(attacker.UserId, tradeId, Body("MES", new DateOnly(2026, 7, 21)));

            response.StatusCode.Should().Be(HttpStatusCode.NotFound);
            var row = await GetTradeRowAsync(db, tradeId);
            row!.AccountId.Should().Be(owner.AccountId);
            row.Symbol.Should().Be("MNQ", "別人的交易一個欄位都不得被改");
            row.TradedOn.Should().Be(date);
        }
        finally
        {
            await CleanupAsync(db, owner);
            await CleanupAsync(db, attacker);
        }
    }

    /// <summary>
    /// T5：合法搬移之後**直接查資料庫**——新的 <c>account_id</c> 真的落地，
    /// 且以舊帳戶查不到這筆交易。
    /// <para>
    /// mutation 驗證：把 <c>TradeRepository.UpdateSql</c> 的 <c>account_id = @AccountId</c>
    /// 拿掉，這條必須變紅（回應仍會顯示新帳戶，只斷言回應 JSON 的寫法抓不到）。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task MovesTradeToAnotherOwnAccount_AndPersistsAccountId()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        try
        {
            mine = await SeedAsync(db);
            var accountB = await InsertSecondAccountAsync(db, mine.UserId);
            var date = new DateOnly(2026, 7, 20);
            var tradeId = await InsertTradeAsync(db, mine.UserId, mine.AccountId, "MNQ", date);

            var response = await PutAsync(mine.UserId, tradeId, Body("MNQ", date, accountId: accountB));

            response.StatusCode.Should().Be(HttpStatusCode.OK);
            var row = await GetTradeRowAsync(db, tradeId);
            row!.AccountId.Should().Be(accountB, "新帳戶必須真的寫進資料庫，不是只在回應裡");
            (await CountTradesForAccountAsync(db, mine.UserId, mine.AccountId)).Should().Be(
                0, "以舊帳戶查應該已經找不到這筆交易");
            (await CountTradesForAccountAsync(db, mine.UserId, accountB)).Should().Be(1);
        }
        finally
        {
            await CleanupAsync(db, mine);
        }
    }

    /// <summary>
    /// T6：<c>accountId</c> 送 <c>null</c> 或整個不送 → 200 且沿用原帳戶（舊客戶端相容）。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task KeepsOriginalAccount_WhenAccountIdIsNullOrOmitted()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        try
        {
            mine = await SeedAsync(db);
            var date = new DateOnly(2026, 7, 20);
            var tradeId = await InsertTradeAsync(db, mine.UserId, mine.AccountId, "MNQ", date);

            var omitted = await PutAsync(mine.UserId, tradeId, Body("MNQ", date));
            omitted.StatusCode.Should().Be(HttpStatusCode.OK);
            (await GetTradeRowAsync(db, tradeId))!.AccountId.Should().Be(mine.AccountId);

            var explicitNull = await PutAsync(mine.UserId, tradeId, Body("MNQ", date, accountId: null, includeAccountId: true));
            explicitNull.StatusCode.Should().Be(HttpStatusCode.OK);
            (await GetTradeRowAsync(db, tradeId))!.AccountId.Should().Be(mine.AccountId);
        }
        finally
        {
            await CleanupAsync(db, mine);
        }
    }

    // ---------------------------------------------------------------------
    // 筆記跟著交易（逐筆交易筆記計畫 S2：PUT /api/trades/{id} 新合約）
    //
    // 舊合約（改寫前的 T8–T10e）：編輯改到「帳戶／商品／日期」時把商品×日日記（journal_entries）搬到新鍵，
    // 目標鍵已有日記回 409，回應帶 journalMoved。0029 起筆記綁 trade_id（trade_journals，複合外鍵
    // (user_id, trade_id) → trades），改這三欄不會造成任何鍵衝突，所以：
    //   - 舊「目標鍵已有日記 → 409」的形狀（T10／T10b）改為斷言 **200**；
    //   - 舊「journalMoved true／false」的斷言改為斷言回應**沒有** journalMoved；
    //   - 舊「日記被搬到新鍵」的斷言改為：trade_journals 那一列仍掛同一 trade_id、內容逐字不變，
    //     凍結的 journal_entries **原地不動**（不再隨編輯搬移；刪交易靠 source_journal_entry_id，已不依賴鍵）。
    //   - 舊 T9／T10c／T10e 區分的是「舊鍵還有沒有交易／舊鍵有沒有日記」——那些條件只在搬移邏輯裡有意義，
    //     搬移移除後已無可區分的行為，併入下列測試的資料形狀（含同鍵兄弟交易、目標鍵既有日記）。
    // ---------------------------------------------------------------------

    /// <summary>
    /// T8（改寫）：**不送 accountId、只改商品** → 200、回應沒有 <c>journalMoved</c>；
    /// 該筆的 <c>trade_journals</c> 仍掛同一 <c>trade_id</c>、內容逐字不變；凍結舊日記原地不動。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task EditSymbol_Returns200_TradeJournalStaysOnSameTrade_FrozenJournalNotMoved()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        try
        {
            mine = await SeedAsync(db);
            var date = new DateOnly(2026, 7, 20);
            var tradeId = await InsertTradeAsync(db, mine.UserId, mine.AccountId, "MNQ", date);
            await InsertJournalAsync(db, mine.UserId, mine.AccountId, "MNQ", date, "<p>凍結的舊日記</p>");
            await PutTradeJournalAsync(mine.UserId, tradeId, "<p>這筆交易的筆記</p>", "Calm");

            var response = await PutAsync(mine.UserId, tradeId, Body("MES", date));

            response.StatusCode.Should().Be(HttpStatusCode.OK);
            var body = await response.Content.ReadAsStringAsync();
            body.Should().NotContain("journalMoved");
            AssertResponseIsTrade(body, tradeId, mine.AccountId, "MES", date);
            (await GetTradeRowAsync(db, tradeId))!.Symbol.Should().Be("MES");

            await AssertTradeJournalIntactAsync(db, tradeId, mine.UserId, "<p>這筆交易的筆記</p>", "Calm");
            (await GetJournalNotesAsync(db, mine.UserId, mine.AccountId, "MNQ", date))
                .Should().Be("<p>凍結的舊日記</p>", "凍結表不再隨編輯搬移");
            (await GetJournalNotesAsync(db, mine.UserId, mine.AccountId, "MES", date)).Should().BeNull();
            (await CountJournalsAsync(db, mine.UserId)).Should().Be(1);
        }
        finally
        {
            await CleanupAsync(db, mine);
        }
    }

    /// <summary>
    /// T10（改寫）：**只改日期**，且目標鍵已有交易＋（交易筆記與凍結舊日記）——舊合約的 409 形狀 → 現在 **200**。
    /// <para>
    /// 直接查資料庫：trades 的新日期落地；本筆與目標鍵那筆各自的 <c>trade_journals</c> 都逐字不變
    /// （各掛各的 trade_id，沒有誰覆寫誰）；兩則凍結舊日記原地不動。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task EditDate_IntoKeyThatHasNotes_Returns200_Not409_AndNothingIsOverwritten()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        try
        {
            mine = await SeedAsync(db);
            var oldDate = new DateOnly(2026, 7, 20);
            var newDate = new DateOnly(2026, 7, 21);
            var tradeId = await InsertTradeAsync(db, mine.UserId, mine.AccountId, "MNQ", oldDate);
            var sibling = await InsertTradeAsync(db, mine.UserId, mine.AccountId, "MNQ", oldDate); // 舊鍵留下的另一筆
            await InsertJournalAsync(db, mine.UserId, mine.AccountId, "MNQ", oldDate, "<p>舊鍵的凍結日記</p>");
            var target = await InsertTradeAsync(db, mine.UserId, mine.AccountId, "MNQ", newDate);
            await InsertJournalAsync(db, mine.UserId, mine.AccountId, "MNQ", newDate, "<p>目標鍵的凍結日記</p>");
            await PutTradeJournalAsync(mine.UserId, tradeId, "<p>被編輯那筆的筆記</p>", "FOMO");
            await PutTradeJournalAsync(mine.UserId, target, "<p>目標鍵那筆的筆記</p>", "Calm");

            var response = await PutAsync(mine.UserId, tradeId, Body("MNQ", newDate));

            response.StatusCode.Should().Be(HttpStatusCode.OK, "筆記綁 trade_id，改日期不再有鍵衝突（舊合約為 409）");
            var body = await response.Content.ReadAsStringAsync();
            body.Should().NotContain("journalMoved");
            AssertResponseIsTrade(body, tradeId, mine.AccountId, "MNQ", newDate);
            (await GetTradeRowAsync(db, tradeId))!.TradedOn.Should().Be(newDate);

            await AssertTradeJournalIntactAsync(db, tradeId, mine.UserId, "<p>被編輯那筆的筆記</p>", "FOMO");
            await AssertTradeJournalIntactAsync(db, target, mine.UserId, "<p>目標鍵那筆的筆記</p>", "Calm");
            (await GetTradeJournalRowAsync(db, sibling)).Should().BeNull("兄弟交易本來就沒有筆記，也不得被生出一篇");

            (await GetJournalNotesAsync(db, mine.UserId, mine.AccountId, "MNQ", oldDate))
                .Should().Be("<p>舊鍵的凍結日記</p>");
            (await GetJournalNotesAsync(db, mine.UserId, mine.AccountId, "MNQ", newDate))
                .Should().Be("<p>目標鍵的凍結日記</p>");
            (await CountJournalsAsync(db, mine.UserId)).Should().Be(2);
        }
        finally
        {
            await CleanupAsync(db, mine);
        }
    }

    /// <summary>
    /// T10b（改寫）：**改帳戶**到另一個自有帳戶，且目標帳戶同日同商品已有交易＋筆記——舊合約的 409 形狀 → 現在 **200**。
    /// 新帳戶落地、兩筆交易各自的筆記逐字不變、兩則凍結舊日記原地不動。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task EditAccount_IntoKeyThatHasNotes_Returns200_Not409_AndNothingIsOverwritten()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        try
        {
            mine = await SeedAsync(db);
            var accountB = await InsertSecondAccountAsync(db, mine.UserId);
            var date = new DateOnly(2026, 7, 20);
            var tradeId = await InsertTradeAsync(db, mine.UserId, mine.AccountId, "MNQ", date);
            await InsertJournalAsync(db, mine.UserId, mine.AccountId, "MNQ", date, "<p>A 帳戶的凍結日記</p>");
            var target = await InsertTradeAsync(db, mine.UserId, accountB, "MNQ", date);
            await InsertJournalAsync(db, mine.UserId, accountB, "MNQ", date, "<p>B 帳戶的凍結日記</p>");
            await PutTradeJournalAsync(mine.UserId, tradeId, "<p>搬帳戶那筆的筆記</p>", "Confident");
            await PutTradeJournalAsync(mine.UserId, target, "<p>B 帳戶那筆的筆記</p>");

            var response = await PutAsync(mine.UserId, tradeId, Body("MNQ", date, accountId: accountB));

            response.StatusCode.Should().Be(HttpStatusCode.OK, "筆記綁 trade_id，改帳戶不再有鍵衝突（舊合約為 409）");
            var body = await response.Content.ReadAsStringAsync();
            body.Should().NotContain("journalMoved");
            AssertResponseIsTrade(body, tradeId, accountB, "MNQ", date);
            (await GetTradeRowAsync(db, tradeId))!.AccountId.Should().Be(accountB);

            await AssertTradeJournalIntactAsync(db, tradeId, mine.UserId, "<p>搬帳戶那筆的筆記</p>", "Confident");
            await AssertTradeJournalIntactAsync(db, target, mine.UserId, "<p>B 帳戶那筆的筆記</p>");

            (await GetJournalNotesAsync(db, mine.UserId, mine.AccountId, "MNQ", date))
                .Should().Be("<p>A 帳戶的凍結日記</p>");
            (await GetJournalNotesAsync(db, mine.UserId, accountB, "MNQ", date))
                .Should().Be("<p>B 帳戶的凍結日記</p>");
        }
        finally
        {
            await CleanupAsync(db, mine);
        }
    }

    /// <summary>
    /// T10d（改寫）：鍵三要素**皆未變更**（只改進出場價與口數）→ 200、沒有 <c>journalMoved</c>、
    /// 一般編輯真的存進去、筆記與凍結日記都不變。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task PlainEdit_WithUnchangedKey_Returns200_AndLeavesNotesUntouched()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        try
        {
            mine = await SeedAsync(db);
            var date = new DateOnly(2026, 7, 20);
            var tradeId = await InsertTradeAsync(db, mine.UserId, mine.AccountId, "MNQ", date);
            await InsertJournalAsync(db, mine.UserId, mine.AccountId, "MNQ", date, "<p>唯一一筆的凍結日記</p>");
            await PutTradeJournalAsync(mine.UserId, tradeId, "<p>唯一一筆的筆記</p>");

            var response = await PutAsync(mine.UserId, tradeId, Body("MNQ", date, entry: 21500m, exit: 21550m, qty: 2));

            response.StatusCode.Should().Be(HttpStatusCode.OK);
            (await response.Content.ReadAsStringAsync()).Should().NotContain("journalMoved");
            var row = await GetTradeRowAsync(db, tradeId);
            row!.AccountId.Should().Be(mine.AccountId);
            row.Symbol.Should().Be("MNQ");
            row.TradedOn.Should().Be(date);
            row.EntryPrice.Should().Be(21500m, "一般編輯本身要真的存進去");
            await AssertTradeJournalIntactAsync(db, tradeId, mine.UserId, "<p>唯一一筆的筆記</p>");
            (await GetJournalNotesAsync(db, mine.UserId, mine.AccountId, "MNQ", date))
                .Should().Be("<p>唯一一筆的凍結日記</p>");
        }
        finally
        {
            await CleanupAsync(db, mine);
        }
    }

    /// <summary>
    /// T11（租戶鐵律，改寫）：另一位使用者持有**字面完全相同**的 (account_id, symbol, entry_date) 凍結日記、
    /// 且有自己的交易筆記時，這次編輯不得動到他的任何東西。
    /// <para>
    /// 凍結日記的資料形狀沿用 <see cref="TradeDeleteJournalLinkageTests"/>：<c>journal_entries</c> 對
    /// <c>accounts</c> 沒有外鍵，插得進「別人的 user_id ＋ 我的 account_id」。<c>trade_journals</c> 有複合外鍵，
    /// 那種錯綁列插不進去，所以別人的交易筆記掛在他自己的交易上。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task NeverTouchesAnotherUsersNotes_WithIdenticalKey()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        Fixture? theirs = null;
        try
        {
            mine = await SeedAsync(db);
            theirs = await SeedAsync(db);
            var date = new DateOnly(2026, 7, 20);
            var tradeId = await InsertTradeAsync(db, mine.UserId, mine.AccountId, "MNQ", date);
            var theirTrade = await InsertTradeAsync(db, theirs.UserId, theirs.AccountId, "MNQ", date);
            await InsertJournalAsync(db, mine.UserId, mine.AccountId, "MNQ", date, "<p>我的凍結日記</p>");
            await InsertJournalAsync(db, theirs.UserId, mine.AccountId, "MNQ", date, "<p>別人的凍結日記</p>");
            await PutTradeJournalAsync(mine.UserId, tradeId, "<p>我的筆記</p>");
            await PutTradeJournalAsync(theirs.UserId, theirTrade, "<p>別人的筆記</p>");

            var response = await PutAsync(mine.UserId, tradeId, Body("MES", date));

            response.StatusCode.Should().Be(HttpStatusCode.OK);
            await AssertTradeJournalIntactAsync(db, tradeId, mine.UserId, "<p>我的筆記</p>");
            await AssertTradeJournalIntactAsync(db, theirTrade, theirs.UserId, "<p>別人的筆記</p>");
            (await GetJournalNotesAsync(db, theirs.UserId, mine.AccountId, "MNQ", date))
                .Should().Be("<p>別人的凍結日記</p>", "另一位使用者的同字面日記絕不能被搬走或改掉");
            (await GetJournalNotesAsync(db, theirs.UserId, mine.AccountId, "MES", date)).Should().BeNull();
            (await CountJournalsAsync(db, theirs.UserId)).Should().Be(1);
            (await GetTradeRowAsync(db, theirTrade))!.Symbol.Should().Be("MNQ", "別人的交易不得被改");
        }
        finally
        {
            await CleanupAsync(db, mine);
            await CleanupAsync(db, theirs);
        }
    }

    /// <summary>
    /// T12：編輯交易（改商品＋日期）**不得**動到當日的每日總結。
    /// <para>
    /// <c>daily_summaries</c> 的鍵只有 (user_id, entry_date)，記的是那一天本身，
    /// 與個別交易沒有一對一關係——理由與刪除路徑相同（見
    /// <c>TradeRepository.DeleteWithJournalAsync</c> 的註解）。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task NeverTouchesDailySummary_WhenKeyFieldsChange()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        try
        {
            mine = await SeedAsync(db);
            var date = new DateOnly(2026, 7, 20);
            var tradeId = await InsertTradeAsync(db, mine.UserId, mine.AccountId, "MNQ", date);
            await InsertJournalAsync(db, mine.UserId, mine.AccountId, "MNQ", date, "<p>筆記</p>");
            await InsertDailySummaryAsync(db, mine.UserId, date);

            var response = await PutAsync(mine.UserId, tradeId, Body("MES", new DateOnly(2026, 7, 22)));

            response.StatusCode.Should().Be(HttpStatusCode.OK);
            (await CountDailySummariesAsync(db, mine.UserId)).Should().Be(
                1, "每日總結記的是那一天本身，與個別交易無一對一關係，不得被連帶刪除或搬走");
            (await GetDailySummaryNotesAsync(db, mine.UserId, date)).Should().Be("<p>當日檢討</p>");
        }
        finally
        {
            await CleanupAsync(db, mine);
        }
    }

    /// <summary>
    /// 斷言 <c>trade_journals</c> 那一列仍掛在同一 <c>trade_id</c>、<c>user_id</c> 不變、內容逐字不變。
    /// </summary>
    private static async Task AssertTradeJournalIntactAsync(
        IDbConnectionFactory db, long tradeId, long userId, string notes, params string[] emotions)
    {
        var row = await GetTradeJournalRowAsync(db, tradeId);
        row.Should().NotBeNull($"交易 {tradeId} 的筆記必須仍掛在同一 trade_id 上");
        row!.UserId.Should().Be(userId, "歸屬不得被編輯交易改掉");
        row.Notes.Should().Be(notes, "編輯交易不得改動筆記內容");
        row.Emotions.Should().Equal(emotions);
    }

    /// <summary>
    /// 斷言回應是一筆交易（新合約：與 <c>TradeViewModel</c> 同形狀）且反映了這次編輯。
    /// </summary>
    private static void AssertResponseIsTrade(
        string body, long tradeId, string accountId, string sym, DateOnly date)
    {
        using var json = System.Text.Json.JsonDocument.Parse(body);
        var root = json.RootElement;
        root.GetProperty("id").GetString().Should().Be(tradeId.ToString());
        root.GetProperty("accountId").GetString().Should().Be(accountId);
        root.GetProperty("sym").GetString().Should().Be(sym);
        root.GetProperty("date").GetString().Should().Be(date.ToString("yyyy-MM-dd"));
    }

    // ---------------------------------------------------------------------
    // 基礎設施
    // ---------------------------------------------------------------------

    /// <summary>
    /// 把回應裡的 <c>traceId</c> 值換成固定字串（見 T3 的說明）。
    /// </summary>
    private static string MaskTraceId(string body)
        => System.Text.RegularExpressions.Regex.Replace(body, "\"traceId\":\"[^\"]*\"", "\"traceId\":\"<masked>\"");

    /// <summary>
    /// 新增後修改費用，再只改備註。確認更新回應與重讀結果都保留歷史欄位。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task CreateAndEdit_PreservesTicksNetChargesTagsAndTimes_AfterReload()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        try
        {
            mine = await SeedAsync(db);
            _apiFactory = new TradeEditApiFactory();
            using var client = _apiFactory.CreateClient();
            client.DefaultRequestHeaders.Add(HeaderUserTestAuthHandler.UserHeader, mine.UserId.ToString());
            var body = Body("6E", new DateOnly(2026, 7, 20), mine.AccountId, entry: 1.10000m, exit: 1.10005m);
            body["openedAt"] = "2026-07-20T23:59:19+08:00";
            body["closedAt"] = "2026-07-21T00:14:56+08:00";
            body["tags"] = new[] { "setup", "news" };
            body["charges"] = 0;
            using var response = await client.PostAsJsonAsync("/api/trades", body);
            response.StatusCode.Should().Be(HttpStatusCode.Created);
            var trade = await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
            var id = long.Parse(trade.GetProperty("id").GetString()!);
            trade.GetProperty("pnl").GetDecimal().Should().Be(6.25m);
            (await GetTradeRowAsync(db, id))!.ExitPrice.Should().Be(1.10005m);
            trade.GetProperty("pnlSource").GetString().Should().Be("calculated");
            trade.GetProperty("holdingMinutes").GetInt32().Should().Be(16);
            body["pnl"] = 3.17m;
            body["charges"] = 2.22m;
            body["closedAt"] = "2026-07-21T00:15:56+08:00";
            (await PutAsync(mine.UserId, id, body)).EnsureSuccessStatusCode();

            // 舊版本曾讓使用者記下停損價。現在只有讀取、匯出與編輯回應可帶回。
            await using (var connection = await db.CreateOpenConnectionAsync())
            {
                await connection.ExecuteAsync(
                    "UPDATE trades SET stop_loss = 1.0955 WHERE user_id = @UserId AND id = @Id",
                    new { mine.UserId, Id = id });
            }

            var notesOnly = Body("6E", new DateOnly(2026, 7, 20), entry: 1.10000m, exit: 1.10005m);
            notesOnly.Remove("tags");
            notesOnly["notes"] = "只改備註";
            using var update = await PutAsync(mine.UserId, id, notesOnly);
            update.EnsureSuccessStatusCode();
            var updated = await update.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
            updated.GetProperty("stopLoss").GetDecimal().Should().Be(1.0955m);
            var exported = await client.GetFromJsonAsync<System.Text.Json.JsonElement>("/api/export");
            var saved = exported.GetProperty("trades").EnumerateArray().Single();
            saved.GetProperty("stopLoss").GetDecimal().Should().Be(1.0955m);
            saved.GetProperty("pnl").GetDecimal().Should().Be(3.17m);
            saved.GetProperty("charges").GetDecimal().Should().Be(2.22m);
            saved.GetProperty("pnlSource").GetString().Should().Be("provided");
            saved.GetProperty("entry").GetDecimal().Should().Be(1.1m);
            saved.GetProperty("exit").GetDecimal().Should().Be(1.10005m);
            saved.GetProperty("holdingMinutes").GetInt32().Should().Be(17);
            saved.GetProperty("openedAt").GetDateTimeOffset().Should().Be(DateTimeOffset.Parse("2026-07-20T15:59:19Z"));
            saved.GetProperty("closedAt").GetDateTimeOffset().Should().Be(DateTimeOffset.Parse("2026-07-20T16:15:56Z"));
            saved.GetProperty("tags").EnumerateArray().Select(tag => tag.GetString()).Should().Equal("setup", "news");
            saved.GetProperty("notes").GetString().Should().Be("只改備註");

            notesOnly["recalculatePnl"] = true;
            var recalculated = await PutAsync(mine.UserId, id, notesOnly);
            var net = await recalculated.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
            net.GetProperty("pnl").GetDecimal().Should().Be(1.97m);
            net.GetProperty("charges").GetDecimal().Should().Be(4.28m);
            net.GetProperty("pnlSource").GetString().Should().Be("calculated");
        }
        finally
        {
            await CleanupAsync(db, mine);
        }
    }

    [RequiresTestDatabaseFact]
    public async Task InvalidTradeFields_AreRejectedBeforeCreateUpdateAndImport()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        try
        {
            mine = await SeedAsync(db);
            _apiFactory = new TradeEditApiFactory();
            using var client = _apiFactory.CreateClient();
            client.DefaultRequestHeaders.Add(HeaderUserTestAuthHandler.UserHeader, mine.UserId.ToString());
            var date = new DateOnly(2026, 7, 20);
            var id = await InsertTradeAsync(db, mine.UserId, mine.AccountId, "MNQ", date);
            foreach (var (field, value) in new (string, object)[]
            {
                ("qty", 1.5m), ("qty", 0), ("qty", -1), ("entry", 1.123456789m),
                ("exit", 1.123456789m), ("charges", -5), ("pnl", 1.001m), ("side", "unknown"),
                ("closedAt", "2026-07-20T09:00:00Z"),
            })
            {
                var row = Body("MNQ", date, mine.AccountId);
                row["openedAt"] = "2026-07-20T10:00:00Z";
                row[field] = value;
                var batch = new { accountId = mine.AccountId, trades = new[] { row } };
                (await client.PostAsJsonAsync("/api/trades", row)).StatusCode.Should().Be(HttpStatusCode.BadRequest, field);
                (await client.PutAsJsonAsync($"/api/trades/{id}", row)).StatusCode.Should().Be(HttpStatusCode.BadRequest, field);
                (await client.PostAsJsonAsync("/api/trades/import", batch)).StatusCode.Should().Be(HttpStatusCode.BadRequest, field);
            }
            (await CountTradesForAccountAsync(db, mine.UserId, mine.AccountId)).Should().Be(1);
        }
        finally
        {
            await CleanupAsync(db, mine);
        }
    }

    [RequiresTestDatabaseFact]
    public async Task Import_MappedAccountsMustAllBelongToUser_AndPreservePricesAmountsAndTimes()
    {
        var db = CreateFactory();
        Fixture? mine = null;
        Fixture? theirs = null;
        try
        {
            mine = await SeedAsync(db);
            theirs = await SeedAsync(db);
            var otherAccount = await InsertSecondAccountAsync(db, mine.UserId);
            _apiFactory = new TradeEditApiFactory();
            using var client = _apiFactory.CreateClient();
            client.DefaultRequestHeaders.Add(HeaderUserTestAuthHandler.UserHeader, mine.UserId.ToString());
            var date = new DateOnly(2026, 7, 20);
            var first = Body("6E", date, entry: 1.10005m, exit: 1.1m);
            first["charges"] = 0m;
            first["pnl"] = -6.25m;
            first["pnlSource"] = "calculated";
            first["openedAt"] = "2026-07-20T03:21:54.123Z";
            first["closedAt"] = "2026-07-20T03:41:55Z";
            var second = Body("MNQ", date, entry: 20000m, exit: 20010m);
            second["destinationAccountId"] = theirs.AccountId;
            second["pnl"] = 0m;
            second["pnlSource"] = "legacy";
            second["notes"] = "保留匯入的交易備註";
            var batch = new { accountId = mine.AccountId, trades = new[] { first, second } };

            var blocked = await client.PostAsJsonAsync("/api/trades/import", batch);
            blocked.StatusCode.Should().Be(HttpStatusCode.NotFound);
            (await CountTradesForAccountAsync(db, mine.UserId, mine.AccountId)).Should().Be(0);
            (await CountTradesForAccountAsync(db, theirs.UserId, theirs.AccountId)).Should().Be(0);

            second["destinationAccountId"] = otherAccount;
            (await client.PostAsJsonAsync("/api/trades/import", batch)).EnsureSuccessStatusCode();
            var export = await client.GetFromJsonAsync<System.Text.Json.JsonElement>("/api/export");
            var trades = export.GetProperty("trades").EnumerateArray()
                .ToDictionary(row => row.GetProperty("accountId").GetString()!);
            trades.Should().HaveCount(2);
            var tick = trades[mine.AccountId];
            tick.GetProperty("entry").GetDecimal().Should().Be(1.10005m);
            tick.GetProperty("pnl").GetDecimal().Should().Be(-6.25m);
            tick.GetProperty("pnlSource").GetString().Should().Be("calculated");
            tick.GetProperty("openedAt").GetDateTimeOffset().Millisecond.Should().Be(123);
            var legacy = trades[otherAccount];
            legacy.GetProperty("pnl").GetDecimal().Should().Be(0m);
            legacy.GetProperty("pnlSource").GetString().Should().Be("legacy");
            legacy.GetProperty("charges").ValueKind.Should().Be(System.Text.Json.JsonValueKind.Null);
            legacy.GetProperty("notes").GetString().Should().Be("保留匯入的交易備註");
        }
        finally
        {
            await CleanupAsync(db, mine);
            await CleanupAsync(db, theirs);
        }
    }

    private async Task<HttpResponseMessage> PutAsync(long userId, long tradeId, Dictionary<string, object?> body)
    {
        _apiFactory ??= new TradeEditApiFactory();
        var client = _apiFactory.CreateClient();
        var request = new HttpRequestMessage(HttpMethod.Put, $"/api/trades/{tradeId}")
        {
            Content = JsonContent.Create(body),
        };
        request.Headers.Add(HeaderUserTestAuthHandler.UserHeader, userId.ToString());
        return await client.SendAsync(request);
    }

    /// <summary>
    /// 以本人身分經正式端點 <c>PUT /api/journal/trades/{tradeId}</c> 寫一篇交易筆記（前置資料；必須 204）。
    /// </summary>
    private async Task PutTradeJournalAsync(long userId, long tradeId, string notes, params string[] emotions)
    {
        _apiFactory ??= new TradeEditApiFactory();
        var client = _apiFactory.CreateClient();
        var request = new HttpRequestMessage(HttpMethod.Put, $"/api/journal/trades/{tradeId}")
        {
            Content = JsonContent.Create(new Dictionary<string, object?>
            {
                ["notes"] = notes,
                ["emotions"] = emotions,
                ["mistakes"] = Array.Empty<object>(),
            }),
        };
        request.Headers.Add(HeaderUserTestAuthHandler.UserHeader, userId.ToString());
        var response = await client.SendAsync(request);
        response.StatusCode.Should().Be(HttpStatusCode.NoContent, "前置：交易筆記寫入成功");
    }

    /// <summary>
    /// 組出 PUT 的請求 body。<paramref name="includeAccountId"/> 為 <c>false</c> 時
    /// **整個欄位不出現**（模擬舊客戶端），為 <c>true</c> 時才帶（可帶 <c>null</c>）。
    /// </summary>
    private static Dictionary<string, object?> Body(
        string sym,
        DateOnly date,
        string? accountId = null,
        bool includeAccountId = false,
        decimal entry = 100m,
        decimal exit = 110m,
        int qty = 1)
    {
        var body = new Dictionary<string, object?>
        {
            ["sym"] = sym,
            ["side"] = "Long",
            ["entry"] = entry,
            ["exit"] = exit,
            ["qty"] = qty,
            ["date"] = date.ToString("yyyy-MM-dd"),
            ["tags"] = Array.Empty<string>(),
        };

        if (accountId is not null || includeAccountId)
        {
            body["accountId"] = accountId;
        }

        return body;
    }

    /// <summary>
    /// 以真實資料庫為後端、以標頭指定身分的應用程式實例。
    /// <para>
    /// 環境設為 <c>Testing</c> 只為了略過啟動時的 migration（schema 由開發者事先套用），
    /// **repository 一律用真的**——這個切片要驗的正是 SQL 本身。
    /// </para>
    /// </summary>
    private class TradeEditApiFactory : WebApplicationFactory<ReferenceProgram>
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
            VALUES (@email, 'not-a-real-hash', 'Trade Edit Test', false)
            RETURNING id;
            """,
            new { email = $"edit-itest-{suffix}@example.invalid" });

        var platformId = $"edit-p-{suffix}";
        var accountId = $"edit-a-{suffix}";

        await connection.ExecuteAsync(
            "INSERT INTO platforms (user_id, id, name) VALUES (@userId, @platformId, 'Trade Edit Firm');",
            new { userId, platformId });
        await connection.ExecuteAsync(
            """
            INSERT INTO accounts (user_id, id, platform_id, name, plan_size, stage, status, opened_on)
            VALUES (@userId, @accountId, @platformId, 'Trade Edit Account', 50000, 'Funded', 'Active', DATE '2026-06-01');
            """,
            new { userId, accountId, platformId });

        return new Fixture(userId, platformId, accountId);
    }

    /// <summary>
    /// 在既有使用者名下再開一個帳戶（另起 platform，避免與第一個帳戶共用任何識別碼）。
    /// </summary>
    private static async Task<string> InsertSecondAccountAsync(IDbConnectionFactory factory, long userId)
    {
        var suffix = Guid.NewGuid().ToString("N")[..8];
        var platformId = $"edit-p2-{suffix}";
        var accountId = $"edit-a2-{suffix}";

        await using var connection = await factory.CreateOpenConnectionAsync();
        await connection.ExecuteAsync(
            "INSERT INTO platforms (user_id, id, name) VALUES (@userId, @platformId, 'Trade Edit Firm 2');",
            new { userId, platformId });
        await connection.ExecuteAsync(
            """
            INSERT INTO accounts (user_id, id, platform_id, name, plan_size, stage, status, opened_on)
            VALUES (@userId, @accountId, @platformId, 'Trade Edit Account 2', 50000, 'Funded', 'Active', DATE '2026-06-01');
            """,
            new { userId, accountId, platformId });

        return accountId;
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

    private static async Task InsertJournalAsync(
        IDbConnectionFactory factory, long userId, string accountId, string symbol, DateOnly entryDate, string notes)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        await connection.ExecuteAsync(
            """
            INSERT INTO journal_entries (user_id, account_id, symbol, entry_date, notes, emotions, mistakes, updated_at)
            VALUES (@userId, @accountId, @symbol, @entryDate, @notes, '{}', '[]', now());
            """,
            new { userId, accountId, symbol, entryDate, notes });
    }

    private static async Task InsertDailySummaryAsync(IDbConnectionFactory factory, long userId, DateOnly entryDate)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        await connection.ExecuteAsync(
            """
            INSERT INTO daily_summaries (user_id, entry_date, mood, notes, updated_at)
            VALUES (@userId, @entryDate, 'Focused', '<p>當日檢討</p>', now());
            """,
            new { userId, entryDate });
    }

    private static async Task<TradeRow?> GetTradeRowAsync(IDbConnectionFactory factory, long id)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.QuerySingleOrDefaultAsync<TradeRow>(
            """
            SELECT account_id  AS AccountId,
                   symbol      AS Symbol,
                   traded_on   AS TradedOn,
                   entry_price AS EntryPrice,
                   exit_price  AS ExitPrice
            FROM trades WHERE id = @id;
            """,
            new { id });
    }

    private static async Task<string?> GetJournalNotesAsync(
        IDbConnectionFactory factory, long userId, string accountId, string symbol, DateOnly entryDate)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.QuerySingleOrDefaultAsync<string?>(
            """
            SELECT notes FROM journal_entries
            WHERE user_id = @userId AND account_id = @accountId
              AND symbol = @symbol AND entry_date = @entryDate;
            """,
            new { userId, accountId, symbol, entryDate });
    }

    private static async Task<TradeJournalRow?> GetTradeJournalRowAsync(IDbConnectionFactory factory, long tradeId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.QuerySingleOrDefaultAsync<TradeJournalRow>(
            "SELECT user_id AS UserId, notes AS Notes, emotions AS Emotions FROM trade_journals WHERE trade_id = @tradeId;",
            new { tradeId });
    }

    private static async Task<int> CountJournalsAsync(IDbConnectionFactory factory, long userId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<int>(
            "SELECT count(*) FROM journal_entries WHERE user_id = @userId;", new { userId });
    }

    private static async Task<int> CountTradesForAccountAsync(
        IDbConnectionFactory factory, long userId, string accountId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<int>(
            "SELECT count(*) FROM trades WHERE user_id = @userId AND account_id = @accountId;",
            new { userId, accountId });
    }

    private static async Task<int> CountDailySummariesAsync(IDbConnectionFactory factory, long userId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<int>(
            "SELECT count(*) FROM daily_summaries WHERE user_id = @userId;", new { userId });
    }

    private static async Task<string?> GetDailySummaryNotesAsync(
        IDbConnectionFactory factory, long userId, DateOnly entryDate)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.QuerySingleOrDefaultAsync<string?>(
            "SELECT notes FROM daily_summaries WHERE user_id = @userId AND entry_date = @entryDate;",
            new { userId, entryDate });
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

    /// <summary>
    /// 直接查回來的 trades 列（供「回應說搬了、資料庫有沒有真的動」的斷言）。
    /// </summary>
    private class TradeRow
    {
        public string AccountId { get; init; } = string.Empty;

        public string Symbol { get; init; } = string.Empty;

        public DateOnly TradedOn { get; init; }

        public decimal EntryPrice { get; init; }

        public decimal ExitPrice { get; init; }
    }

    /// <summary>
    /// 直接查回來的 trade_journals 列。
    /// </summary>
    private class TradeJournalRow
    {
        public long UserId { get; init; }

        public string Notes { get; init; } = string.Empty;

        public string[] Emotions { get; init; } = [];
    }

    private record Fixture(long UserId, string PlatformId, string AccountId);
}
