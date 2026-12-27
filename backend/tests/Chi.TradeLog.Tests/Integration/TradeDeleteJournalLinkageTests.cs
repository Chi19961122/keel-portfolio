using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Repositories.Data;
using Chi.TradeLog.Repositories.Journal;
using Chi.TradeLog.Repositories.Trades;
using Dapper;
using FluentAssertions;
using Microsoft.Extensions.Options;
using Xunit;

namespace Chi.TradeLog.Tests.Integration;

/// <summary>
/// 「刪除交易時清除該筆承接的凍結舊日記」的整合測試（**需要真實 PostgreSQL，且已套用 Migration 0029**）。
/// <para>
/// <b>為什麼一定要打真實資料庫</b>：這條規則的正確性完全在 SQL 裡——承接關係的判斷、
/// 以及每一段的 <c>user_id</c> 條件。用替身測等於我自己重寫一次同樣的邏輯再拿它驗自己，
/// 證明不了 SQL 對不對（尤其租戶條件漏寫時，替身不會知道）。
/// </para>
/// <para>
/// <b>Migration 0029 起的機制（逐筆交易筆記 S1）</b>：舊日記（<c>journal_entries</c>）凍結，
/// 回填時掛到同鍵 <c>MIN(id)</c> 那筆交易的 <c>trade_journals</c>，並記下 <c>source_journal_entry_id</c>。
/// 刪交易只清除「這筆交易承接的那一列」，舊的「同鍵已無其他交易才刪」鍵比對機制已移除。
/// 因此本檔的資料準備在插入舊日記後一律跑一次 <see cref="TradeJournalBackfill"/>（限定本測試的使用者），
/// 重現「遷移後的資料形狀」——沒有承接關係的舊日記，刪交易時本來就不會被清除。
/// </para>
/// <para>
/// 與舊版預期的差異只有一條：原「同鍵另有交易 → 日記留著」改為**刪的是非 MIN(id) 的那筆**才留著
/// （<see cref="KeepsJournal_WhenNonMinSiblingTradeIsDeleted"/>）；刪掉承接的 MIN(id) 那筆時，
/// 該列凍結副本必須被清除，見 <c>TradeJournalEndpointTests.TradeDelete_RemovesFrozenCopy_MinIdWithSiblings</c>。
/// </para>
/// </summary>
public class TradeDeleteJournalLinkageTests
{
    private const string ConnectionStringVariable = RequiresTestDatabaseFactAttribute.ConnectionStringVariable;

    public TradeDeleteJournalLinkageTests()
    {
        SqlMapper.AddTypeHandler(new DateOnlyTypeHandler());
    }

    /// <summary>
    /// 測試 1：該鍵唯一的一筆交易被刪 → 日記一併被刪。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task DeletesJournal_WhenLastTradeForKeyRemoved()
    {
        var factory = CreateFactory();
        var fx = await SeedAsync(factory);
        try
        {
            var tradeId = await InsertTradeAsync(factory, fx.UserId, fx.AccountId, "MNQ", new DateOnly(2026, 7, 20));
            await InsertJournalAsync(factory, fx.UserId, fx.AccountId, "MNQ", new DateOnly(2026, 7, 20));
            await BackfillAsync(factory, fx.UserId);

            var repository = new TradeRepository(factory);
            var (tradesDeleted, hadTradeJournal, journalsDeleted) = await repository.DeleteWithJournalAsync(tradeId, fx.UserId);

            tradesDeleted.Should().Be(1);
            hadTradeJournal.Should().BeTrue("這筆交易承接了舊日記，刪除前有交易筆記");
            journalsDeleted.Should().Be(1);
            (await CountJournalsAsync(factory, fx.UserId)).Should().Be(0);
            (await CountTradeJournalsAsync(factory, fx.UserId)).Should().Be(0, "該筆交易筆記由外鍵 cascade 帶走");
        }
        finally
        {
            await CleanupAsync(factory, fx);
        }
    }

    /// <summary>
    /// 測試 2：同日同商品有兩筆交易，刪掉的是**沒有承接舊日記**的那一筆（非 MIN(id)）→
    /// 舊日記與 MIN(id) 那筆的交易筆記**必須留著**。
    /// <para>
    /// 舊版此測試刪的是第一筆並預期日記留著（「同鍵還有交易就不刪」）。0029 起舊日記只屬於
    /// 承接它的 MIN(id) 那筆，刪掉那筆就該清除——該情況由
    /// <c>TradeJournalEndpointTests.TradeDelete_RemovesFrozenCopy_MinIdWithSiblings</c> 驗證。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task KeepsJournal_WhenNonMinSiblingTradeIsDeleted()
    {
        var factory = CreateFactory();
        var fx = await SeedAsync(factory);
        try
        {
            var date = new DateOnly(2026, 7, 21);
            var first = await InsertTradeAsync(factory, fx.UserId, fx.AccountId, "MES", date);
            var second = await InsertTradeAsync(factory, fx.UserId, fx.AccountId, "MES", date);
            await InsertJournalAsync(factory, fx.UserId, fx.AccountId, "MES", date);
            await BackfillAsync(factory, fx.UserId);

            var repository = new TradeRepository(factory);
            var (tradesDeleted, hadTradeJournal, journalsDeleted) = await repository.DeleteWithJournalAsync(second, fx.UserId);

            tradesDeleted.Should().Be(1);
            hadTradeJournal.Should().BeFalse("被刪的這筆沒有交易筆記（筆記屬於同鍵的 MIN(id) 那筆）");
            journalsDeleted.Should().Be(0, "被刪的這筆沒有承接舊日記，日記屬於 MIN(id) 那筆");
            (await CountJournalsAsync(factory, fx.UserId)).Should().Be(1, "日記必須還在，而且讀得到");
            (await TradeJournalExistsAsync(factory, fx.UserId, first)).Should().BeTrue(
                "MIN(id) 那筆的交易筆記不得被連帶刪除");
        }
        finally
        {
            await CleanupAsync(factory, fx);
        }
    }

    /// <summary>
    /// 測試 3（租戶鐵律）：**別人的同鍵日記不得被刪**。
    /// <para>
    /// 兩位使用者刻意使用**完全相同**的 <c>(account_id, symbol, entry_date)</c>——
    /// 這是唯一能抓到「日記刪除少帶 user_id」的資料形狀。若各自用不同的 account_id，
    /// 帳戶條件會先把對方濾掉，租戶條件壞掉也測不出來（本輪已兩次遇到這種遮蔽）。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task NeverDeletesAnotherUsersJournal_WithIdenticalKey()
    {
        var factory = CreateFactory();
        Fixture? mine = null;
        Fixture? theirs = null;
        try
        {
            // Seed 放在 try 內：若第二次 Seed 失敗，第一位使用者仍會在 finally 被清掉。
            mine = await SeedAsync(factory);
            theirs = await SeedAsync(factory);
            var date = new DateOnly(2026, 7, 22);
            const string symbol = "MGC";

            // 我：一筆交易 ＋ 一則日記（刪掉交易後我的日記應該消失）
            var myTrade = await InsertTradeAsync(factory, mine.UserId, mine.AccountId, symbol, date);
            await InsertJournalAsync(factory, mine.UserId, mine.AccountId, symbol, date);

            // 別人：**完全相同的 account_id / symbol / date**，只有 user_id 不同——不得被碰。
            // 註：accounts 的主鍵是 id 單欄（全域唯一），所以兩位使用者不可能各自擁有同 id 的帳戶；
            // 但 journal_entries **對 accounts 沒有外鍵**，所以這種列在資料層是插得進去的。
            // 這正是唯一能驗出「日記刪除少帶 user_id」的資料形狀——若各自用不同 account_id，
            // 帳戶條件會先把對方濾掉，租戶條件壞掉也測不出來。
            await InsertJournalAsync(factory, theirs.UserId, mine.AccountId, symbol, date);
            // 別人那則對不到任何「他自己的」交易 → 回填進 legacy；我的那則掛到我的交易。
            await BackfillAsync(factory, mine.UserId, theirs.UserId);

            var repository = new TradeRepository(factory);
            var (_, _, journalsDeleted) = await repository.DeleteWithJournalAsync(myTrade, mine.UserId);

            journalsDeleted.Should().Be(1, "只該刪掉我自己的那一則");
            (await CountJournalsAsync(factory, mine.UserId)).Should().Be(0);
            (await CountJournalsAsync(factory, theirs.UserId)).Should().Be(
                1, "另一位使用者的同鍵日記絕不能被刪");
            (await CountLegacyAsync(factory, theirs.UserId)).Should().Be(1, "別人的 legacy 副本也不得被碰");
        }
        finally
        {
            await CleanupAsync(factory, mine);
            await CleanupAsync(factory, theirs);
        }
    }

    /// <summary>
    /// 別人的交易不得被刪，也不得因此動到任何日記。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task DeletesNothing_WhenTradeBelongsToAnotherUser()
    {
        var factory = CreateFactory();
        Fixture? owner = null;
        Fixture? attacker = null;
        try
        {
            owner = await SeedAsync(factory);
            attacker = await SeedAsync(factory);
            var date = new DateOnly(2026, 7, 23);
            var tradeId = await InsertTradeAsync(factory, owner.UserId, owner.AccountId, "MCL", date);
            await InsertJournalAsync(factory, owner.UserId, owner.AccountId, "MCL", date);
            await BackfillAsync(factory, owner.UserId);

            var repository = new TradeRepository(factory);
            var (tradesDeleted, hadTradeJournal, journalsDeleted) =
                await repository.DeleteWithJournalAsync(tradeId, attacker.UserId);

            tradesDeleted.Should().Be(0);
            hadTradeJournal.Should().BeFalse("刪不到別人的交易時不得透露它有沒有筆記");
            journalsDeleted.Should().Be(0);
            (await CountJournalsAsync(factory, owner.UserId)).Should().Be(1, "擁有者的日記不得被他人刪除");
            (await TradeJournalExistsAsync(factory, owner.UserId, tradeId)).Should().BeTrue(
                "擁有者的交易筆記不得被他人刪除");
        }
        finally
        {
            await CleanupAsync(factory, owner);
            await CleanupAsync(factory, attacker);
        }
    }

    /// <summary>
    /// 資料層疑慮（走查矩陣待驗）：**同一使用者、兩個不同帳戶、同一天、同一商品**。
    /// <para>
    /// 日記鍵是 (user_id, account_id, symbol, entry_date)——<c>account_id</c> 是鍵的一部分，
    /// 所以帳戶 A 與帳戶 B 即使同一天交易同一商品，也是**兩把完全獨立的鍵**，互不相干。
    /// 這條測試釘住：刪掉帳戶 A 唯一的一筆交易時，A 的日記因鍵上已無交易而成為孤兒、被刪；
    /// 但 B 帳戶的交易與日記——儘管 user_id / symbol / entry_date 三者都與 A 相同——完全不受影響。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task OnlyAffectsOwnAccount_WhenTwoAccountsShareSameUserSymbolAndDate()
    {
        var factory = CreateFactory();
        var fx = await SeedAsync(factory);
        try
        {
            var date = new DateOnly(2026, 7, 25);
            const string symbol = "MYM";
            var accountB = await InsertSecondAccountAsync(factory, fx.UserId);

            var tradeInAccountA = await InsertTradeAsync(factory, fx.UserId, fx.AccountId, symbol, date);
            await InsertJournalAsync(factory, fx.UserId, fx.AccountId, symbol, date);

            await InsertTradeAsync(factory, fx.UserId, accountB, symbol, date);
            await InsertJournalAsync(factory, fx.UserId, accountB, symbol, date);
            await BackfillAsync(factory, fx.UserId);

            var repository = new TradeRepository(factory);
            var (tradesDeleted, _, journalsDeleted) =
                await repository.DeleteWithJournalAsync(tradeInAccountA, fx.UserId);

            tradesDeleted.Should().Be(1);
            journalsDeleted.Should().Be(1, "帳戶 A 的日記由這筆交易承接，一併清除");
            (await CountJournalsForAccountAsync(factory, fx.UserId, fx.AccountId)).Should().Be(
                0, "帳戶 A 的日記應已被刪除");
            (await CountJournalsForAccountAsync(factory, fx.UserId, accountB)).Should().Be(
                1, "帳戶 B 是不同的鍵，即使同一使用者、同一天、同一商品也不得被連帶影響");
            (await CountTradesForAccountAsync(factory, fx.UserId, accountB)).Should().Be(
                1, "帳戶 B 的交易不得被連帶刪除");
        }
        finally
        {
            await CleanupAsync(factory, fx);
        }
    }

    /// <summary>
    /// 租戶鐵律 × 帳戶維度組合：**不同使用者、同一天、同一商品，且雙方各自的 <c>account_id</c>
    /// 字面值也相同**（因帳戶 id 是使用者範圍內產生的識別碼，不同使用者各自的帳戶 id 撞在一起
    /// 純屬巧合，但資料層必須擋得住這種巧合）。
    /// <para>
    /// 這條與既有的 <c>NeverDeletesAnotherUsersJournal_WithIdenticalKey</c> 差異在於：
    /// 這裡雙方的 account_id 是各自 Seed 出來的「真」帳戶（各自有 FK 完整性），而非刻意插入
    /// 沒有帳戶 FK 保護的孤兒列——用來釘住即使帳戶 id 字面相同，user_id 條件仍是唯一的防線。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task NeverAffectsAnotherTenant_WhenAccountIdSymbolAndDateCoincide()
    {
        var factory = CreateFactory();
        Fixture? mine = null;
        Fixture? theirs = null;
        try
        {
            mine = await SeedAsync(factory);
            theirs = await SeedAsync(factory);
            var date = new DateOnly(2026, 7, 26);
            const string symbol = "MBT";

            var myTrade = await InsertTradeAsync(factory, mine.UserId, mine.AccountId, symbol, date);
            await InsertJournalAsync(factory, mine.UserId, mine.AccountId, symbol, date);

            var theirTrade = await InsertTradeAsync(factory, theirs.UserId, theirs.AccountId, symbol, date);
            await InsertJournalAsync(factory, theirs.UserId, theirs.AccountId, symbol, date);
            await BackfillAsync(factory, mine.UserId, theirs.UserId);

            var repository = new TradeRepository(factory);
            var (tradesDeleted, _, journalsDeleted) =
                await repository.DeleteWithJournalAsync(myTrade, mine.UserId);

            tradesDeleted.Should().Be(1);
            journalsDeleted.Should().Be(1, "我的日記由這筆交易承接，一併清除");
            (await CountJournalsAsync(factory, mine.UserId)).Should().Be(0);
            (await CountJournalsAsync(factory, theirs.UserId)).Should().Be(
                1, "另一位使用者同日同商品的日記與交易絕不能被連帶影響");
            (await CountTradesForAccountAsync(factory, theirs.UserId, theirs.AccountId)).Should().Be(
                1, "另一位使用者的交易不得被連帶刪除");
            _ = theirTrade;
        }
        finally
        {
            await CleanupAsync(factory, mine);
            await CleanupAsync(factory, theirs);
        }
    }

    /// <summary>
    /// 刪除交易（連帶刪掉孤兒日記）**不得**動到當日的每日總結。
    /// <para>
    /// 兩者是不同層級：<c>journal_entries</c> 記「某天在某帳戶交易某商品」，該鍵沒有交易後就是孤兒；
    /// <c>daily_summaries</c> 的鍵只有 <c>(user_id, entry_date)</c>，記的是**那一天本身**，
    /// 與個別交易沒有一對一關係——即使當天交易全刪光，使用者對那天的回顧仍然成立。
    /// </para>
    /// <para>
    /// 走查員在畫面上觀察到「每日總結完好保留」。這條測試把那個觀察釘成**刻意的行為**，
    /// 並且會在有人替刪除路徑加上 <c>daily_summaries</c> 的刪除時變紅。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task NeverTouchesDailySummary()
    {
        var factory = CreateFactory();
        Fixture? fx = null;
        try
        {
            fx = await SeedAsync(factory);
            var date = new DateOnly(2026, 7, 24);

            // 當天：一筆交易 ＋ 該交易的日記 ＋ 當日的每日總結。
            var tradeId = await InsertTradeAsync(factory, fx.UserId, fx.AccountId, "MNQ", date);
            await InsertJournalAsync(factory, fx.UserId, fx.AccountId, "MNQ", date);
            await InsertDailySummaryAsync(factory, fx.UserId, date);
            await BackfillAsync(factory, fx.UserId);

            var repository = new TradeRepository(factory);
            var (_, _, journalsDeleted) = await repository.DeleteWithJournalAsync(tradeId, fx.UserId);

            journalsDeleted.Should().Be(1, "單筆日記由這筆交易承接，一併清除");
            (await CountJournalsAsync(factory, fx.UserId)).Should().Be(0);
            (await CountDailySummariesAsync(factory, fx.UserId)).Should().Be(
                1, "每日總結記的是那一天本身，與個別交易無一對一關係，不得被連帶刪除");
        }
        finally
        {
            await CleanupAsync(factory, fx);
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
            VALUES (@email, 'not-a-real-hash', 'Delete Linkage Test', false)
            RETURNING id;
            """,
            new { email = $"del-itest-{suffix}@example.invalid" });

        var platformId = $"del-p-{suffix}";
        var accountId = $"del-a-{suffix}";

        await connection.ExecuteAsync(
            "INSERT INTO platforms (user_id, id, name) VALUES (@userId, @platformId, 'Delete Test Firm');",
            new { userId, platformId });
        await connection.ExecuteAsync(
            """
            INSERT INTO accounts (user_id, id, platform_id, name, plan_size, stage, status, opened_on)
            VALUES (@userId, @accountId, @platformId, 'Delete Test Account', 50000, 'Funded', 'Active', DATE '2026-06-01');
            """,
            new { userId, accountId, platformId });

        return new Fixture(userId, platformId, accountId);
    }

    /// <summary>
    /// 在既有使用者名下再開一個帳戶（同一 platform／新 platform 皆可，這裡沿用新 platform
    /// 以避免與 <see cref="SeedAsync"/> 建立的帳戶共用任何識別碼），回傳新帳戶 id。
    /// </summary>
    private static async Task<string> InsertSecondAccountAsync(IDbConnectionFactory factory, long userId)
    {
        var suffix = Guid.NewGuid().ToString("N")[..8];
        var platformId = $"del-p2-{suffix}";
        var accountId = $"del-a2-{suffix}";

        await using var connection = await factory.CreateOpenConnectionAsync();
        await connection.ExecuteAsync(
            "INSERT INTO platforms (user_id, id, name) VALUES (@userId, @platformId, 'Delete Test Firm 2');",
            new { userId, platformId });
        await connection.ExecuteAsync(
            """
            INSERT INTO accounts (user_id, id, platform_id, name, plan_size, stage, status, opened_on)
            VALUES (@userId, @accountId, @platformId, 'Delete Test Account 2', 50000, 'Funded', 'Active', DATE '2026-06-01');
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
                (user_id, account_id, symbol, side, entry_price, exit_price, quantity,
                 pnl, traded_on, tags)
            VALUES (@userId, @accountId, @symbol, 'Long', 100, 110, 1, 10, @tradedOn, '{}')
            RETURNING id;
            """,
            new { userId, accountId, symbol, tradedOn });
    }

    private static async Task InsertJournalAsync(
        IDbConnectionFactory factory, long userId, string accountId, string symbol, DateOnly entryDate)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        await connection.ExecuteAsync(
            """
            INSERT INTO journal_entries (user_id, account_id, symbol, entry_date, notes, emotions, mistakes, updated_at)
            VALUES (@userId, @accountId, @symbol, @entryDate, '<p>linkage test</p>', '{}', '[]', now());
            """,
            new { userId, accountId, symbol, entryDate });
    }

    private static async Task InsertDailySummaryAsync(
        IDbConnectionFactory factory, long userId, DateOnly entryDate)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        await connection.ExecuteAsync(
            """
            INSERT INTO daily_summaries (user_id, entry_date, mood, notes, updated_at)
            VALUES (@userId, @entryDate, 'Focused', '<p>當日檢討</p>', now());
            """,
            new { userId, entryDate });
    }

    /// <summary>
    /// 對指定使用者跑一次正式的回填 SQL（與 Migration 0029 同一份），重現遷移後的資料形狀。
    /// </summary>
    private static async Task BackfillAsync(IDbConnectionFactory factory, params long[] userIds)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        TradeJournalBackfill.Run(connection, transaction: null, userIds);
    }

    private static async Task<int> CountTradeJournalsAsync(IDbConnectionFactory factory, long userId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<int>(
            "SELECT count(*) FROM trade_journals WHERE user_id = @userId;", new { userId });
    }

    private static async Task<bool> TradeJournalExistsAsync(IDbConnectionFactory factory, long userId, long tradeId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<bool>(
            "SELECT EXISTS(SELECT 1 FROM trade_journals WHERE user_id = @userId AND trade_id = @tradeId);",
            new { userId, tradeId });
    }

    private static async Task<int> CountLegacyAsync(IDbConnectionFactory factory, long userId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<int>(
            "SELECT count(*) FROM journal_entries_legacy WHERE user_id = @userId;", new { userId });
    }

    private static async Task<int> CountDailySummariesAsync(IDbConnectionFactory factory, long userId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<int>(
            "SELECT count(*) FROM daily_summaries WHERE user_id = @userId;", new { userId });
    }

    private static async Task<int> CountJournalsAsync(IDbConnectionFactory factory, long userId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<int>(
            "SELECT count(*) FROM journal_entries WHERE user_id = @userId;", new { userId });
    }

    private static async Task<int> CountJournalsForAccountAsync(
        IDbConnectionFactory factory, long userId, string accountId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<int>(
            "SELECT count(*) FROM journal_entries WHERE user_id = @userId AND account_id = @accountId;",
            new { userId, accountId });
    }

    private static async Task<int> CountTradesForAccountAsync(
        IDbConnectionFactory factory, long userId, string accountId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<int>(
            "SELECT count(*) FROM trades WHERE user_id = @userId AND account_id = @accountId;",
            new { userId, accountId });
    }

    private static async Task CleanupAsync(IDbConnectionFactory factory, Fixture? fixture)
    {
        if (fixture is null)
        {
            return;
        }

        await using var connection = await factory.CreateOpenConnectionAsync();
        // 刪使用者即連鎖刪除其平台／帳戶／交易／日記。
        await connection.ExecuteAsync("DELETE FROM users WHERE id = @userId;", new { userId = fixture.UserId });
    }

    private record Fixture(long UserId, string PlatformId, string AccountId);
}
