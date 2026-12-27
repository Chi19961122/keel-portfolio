using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Repositories.Data;
using Chi.TradeLog.Repositories.Journal;
using Dapper;
using FluentAssertions;
using Microsoft.Extensions.Options;
using Npgsql;
using Xunit;

namespace Chi.TradeLog.Tests.Integration;

/// <summary>
/// Migration 0029 回填 SQL（<see cref="TradeJournalBackfill"/>）的整合測試
/// （**需要真實 PostgreSQL，且已套用 Migration 0029**）。
/// <para>
/// <b>測的是正式那一份 SQL</b>：migration 與本測試呼叫同一個 <see cref="TradeJournalBackfill.Run"/>，
/// 不在測試裡另寫一份「應該等價」的版本。
/// </para>
/// <para>
/// <b>隔離方式</b>：共用的本機 DB 已套用 0029、含真實日記。每個測試在**單一 transaction** 內植入
/// 全新使用者的資料、以 <c>@UserIds</c> 只回填這些使用者、斷言後 **rollback**——不撞既有的
/// <c>trade_journals</c> PK，也不重複寫 legacy，什麼都不留下。
/// </para>
/// </summary>
public class TradeJournalBackfillTests
{
    private const string ConnectionStringVariable = RequiresTestDatabaseFactAttribute.ConnectionStringVariable;

    public TradeJournalBackfillTests()
    {
        SqlMapper.AddTypeHandler(new DateOnlyTypeHandler());
    }

    /// <summary>
    /// 同鍵 3 筆交易、1 篇舊日記 → 只掛到 MIN(id)，另兩筆沒有列；<c>source_journal_entry_id</c> = 該日記 id。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task Backfill_AttachesToMinIdTrade()
    {
        await using var scope = await DbScope.BeginAsync();
        var user = await scope.SeedUserAsync();
        var date = new DateOnly(2026, 7, 20);
        var t1 = await scope.InsertTradeAsync(user.UserId, user.AccountId, "MNQ", date);
        var t2 = await scope.InsertTradeAsync(user.UserId, user.AccountId, "MNQ", date);
        var t3 = await scope.InsertTradeAsync(user.UserId, user.AccountId, "MNQ", date);
        var journalId = await scope.InsertJournalAsync(user.UserId, user.AccountId, "MNQ", date);

        scope.Backfill(user.UserId);

        var rows = await scope.TradeJournalsAsync(user.UserId);
        rows.Should().ContainSingle("同鍵只有一篇舊日記，只能掛一筆");
        rows[0].TradeId.Should().Be(new[] { t1, t2, t3 }.Min(), "舊筆記掛到該組 id 最小的那一筆");
        rows[0].SourceJournalEntryId.Should().Be(journalId);
        (await scope.CountLegacyAsync(user.UserId)).Should().Be(0);
        scope.Reconcile(user.UserId).IsClean.Should().BeTrue();
    }

    /// <summary>
    /// 對不到任何交易的舊日記 → 進 legacy（帶 <c>source_journal_entry_id</c>），不進 <c>trade_journals</c>。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task Backfill_OrphanGoesToLegacy()
    {
        await using var scope = await DbScope.BeginAsync();
        var user = await scope.SeedUserAsync();
        // 帳戶存在、但沒有任何交易——孤兒日記的典型形狀。
        var journalId = await scope.InsertJournalAsync(user.UserId, user.AccountId, "MES", new DateOnly(2026, 7, 21));

        scope.Backfill(user.UserId);

        (await scope.TradeJournalsAsync(user.UserId)).Should().BeEmpty();
        var legacy = await scope.LegacyAsync(user.UserId);
        legacy.Should().ContainSingle();
        legacy[0].SourceJournalEntryId.Should().Be(journalId);
        legacy[0].AccountId.Should().Be(user.AccountId);
        legacy[0].Symbol.Should().Be("MES");
        scope.Reconcile(user.UserId).IsClean.Should().BeTrue();
    }

    /// <summary>
    /// 兩位使用者同商品同日各有自己的交易與日記 → 各自掛到自己的交易，不交叉。
    /// <para>
    /// 註：<c>accounts.id</c> 是全域唯一 PK，兩人不可能各自「擁有」字面相同的帳戶 id 並在其上有交易；
    /// 帳戶 id 字面相同的唯一有效形狀見 <see cref="Backfill_JournalOnOthersAccount_BecomesOrphan"/>。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task Backfill_SameKeyTwoUsers_EachGetsOwn()
    {
        await using var scope = await DbScope.BeginAsync();
        var a = await scope.SeedUserAsync();
        var b = await scope.SeedUserAsync();
        var date = new DateOnly(2026, 7, 22);
        var tradeA = await scope.InsertTradeAsync(a.UserId, a.AccountId, "MGC", date);
        var tradeB = await scope.InsertTradeAsync(b.UserId, b.AccountId, "MGC", date);
        var journalA = await scope.InsertJournalAsync(a.UserId, a.AccountId, "MGC", date);
        var journalB = await scope.InsertJournalAsync(b.UserId, b.AccountId, "MGC", date);

        scope.Backfill(a.UserId, b.UserId);

        var rowsA = await scope.TradeJournalsAsync(a.UserId);
        rowsA.Should().ContainSingle();
        rowsA[0].TradeId.Should().Be(tradeA);
        rowsA[0].SourceJournalEntryId.Should().Be(journalA);

        var rowsB = await scope.TradeJournalsAsync(b.UserId);
        rowsB.Should().ContainSingle();
        rowsB[0].TradeId.Should().Be(tradeB);
        rowsB[0].SourceJournalEntryId.Should().Be(journalB);
        scope.Reconcile(a.UserId, b.UserId).IsClean.Should().BeTrue();
    }

    /// <summary>
    /// **B 的日記掛 A 的 account_id，且 A 有同鍵交易**（唯一能驗出回填判準漏 <c>t.user_id = j.user_id</c> 的形狀）
    /// → B 的日記進 legacy；A 的交易**沒有**被掛上任何列。
    /// <para>
    /// 這種日記插得進去，是因為 <c>journal_entries</c> 對 <c>accounts</c> 沒有外鍵。
    /// 若 A、B 各用自己的 account_id，帳戶條件會先把對方濾掉，租戶條件壞掉也測不出來。
    /// mutation 驗證：拿掉判準的 <c>t.user_id = j.user_id</c>，B 的日記會對到 A 的交易，
    /// INSERT 用 <c>j.user_id</c>（B）→ 撞複合外鍵拋例外，本測試變紅。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task Backfill_JournalOnOthersAccount_BecomesOrphan()
    {
        await using var scope = await DbScope.BeginAsync();
        var a = await scope.SeedUserAsync();
        var b = await scope.SeedUserAsync();
        var date = new DateOnly(2026, 7, 23);
        var tradeA = await scope.InsertTradeAsync(a.UserId, a.AccountId, "MCL", date);
        var journalB = await scope.InsertJournalAsync(b.UserId, a.AccountId, "MCL", date);

        scope.Backfill(a.UserId, b.UserId);

        (await scope.TradeJournalExistsAsync(tradeA)).Should().BeFalse("A 的交易不得被掛上 B 的日記");
        (await scope.TradeJournalsAsync(b.UserId)).Should().BeEmpty();
        var legacyB = await scope.LegacyAsync(b.UserId);
        legacyB.Should().ContainSingle("B 的日記對不到 B 自己的交易，是孤兒");
        legacyB[0].SourceJournalEntryId.Should().Be(journalB);
        (await scope.CountLegacyAsync(a.UserId)).Should().Be(0);
        scope.Reconcile(a.UserId, b.UserId).IsClean.Should().BeTrue();
    }

    /// <summary>
    /// 內容逐字保留：notes（含 HTML、截圖 data URL、中文）、emotions、mistakes，承接列與 legacy 列皆同。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task Backfill_PreservesContent()
    {
        await using var scope = await DbScope.BeginAsync();
        var user = await scope.SeedUserAsync();
        var date = new DateOnly(2026, 7, 24);
        const string notes = "<p>追高進場 <b>停損太寬</b></p><img src=\"data:image/jpeg;base64,AAAA\">";
        const string mistakes = """[{"label": "Chased entry", "checked": true}, {"label": "沒等確認", "checked": false}]""";
        string[] emotions = ["FOMO", "焦慮"];
        await scope.InsertTradeAsync(user.UserId, user.AccountId, "MNQ", date);
        await scope.InsertJournalAsync(user.UserId, user.AccountId, "MNQ", date, notes, emotions, mistakes);
        await scope.InsertJournalAsync(user.UserId, user.AccountId, "MYM", date, notes, emotions, mistakes);

        scope.Backfill(user.UserId);

        var attached = (await scope.TradeJournalsAsync(user.UserId)).Should().ContainSingle().Subject;
        attached.Notes.Should().Be(notes);
        attached.Emotions.Should().Equal(emotions);
        attached.Mistakes.Should().Be(await scope.JsonbTextAsync(mistakes), "jsonb 正規化後逐字相同");

        var legacy = (await scope.LegacyAsync(user.UserId)).Should().ContainSingle().Subject;
        legacy.Notes.Should().Be(notes);
        legacy.Emotions.Should().Equal(emotions);
        legacy.Mistakes.Should().Be(await scope.JsonbTextAsync(mistakes));
        scope.Reconcile(user.UserId).ContentMismatchCount.Should().Be(0);
    }

    /// <summary>
    /// 範圍外的使用者不受影響：只回填 <c>@UserIds</c> 內的使用者，範圍外者 <c>trade_journals</c>／legacy 列數不變。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task Backfill_ScopedToUserIds_LeavesOthersUntouched()
    {
        await using var scope = await DbScope.BeginAsync();
        var inScope = await scope.SeedUserAsync();
        var outOfScope = await scope.SeedUserAsync();
        var date = new DateOnly(2026, 7, 25);
        foreach (var user in new[] { inScope, outOfScope })
        {
            await scope.InsertTradeAsync(user.UserId, user.AccountId, "MES", date);
            await scope.InsertJournalAsync(user.UserId, user.AccountId, "MES", date);
            await scope.InsertJournalAsync(user.UserId, user.AccountId, "M2K", date); // 孤兒
        }

        scope.Backfill(inScope.UserId);

        (await scope.TradeJournalsAsync(inScope.UserId)).Should().ContainSingle();
        (await scope.CountLegacyAsync(inScope.UserId)).Should().Be(1);
        (await scope.TradeJournalsAsync(outOfScope.UserId)).Should().BeEmpty("範圍外的使用者不得被回填");
        (await scope.CountLegacyAsync(outOfScope.UserId)).Should().Be(0, "範圍外的使用者不得被寫 legacy");
        scope.Reconcile(inScope.UserId).IsClean.Should().BeTrue();
    }

    /// <summary>
    /// 刪使用者 → 其 legacy 列由 <c>fk_journal_entries_legacy_user</c> cascade 全清（計畫 F4a：
    /// 用 <c>LIKE</c>／CTAS 建表不會帶外鍵，刪使用者會殘留筆記與截圖）。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task UserDelete_RemovesAllLegacyRows()
    {
        await using var scope = await DbScope.BeginAsync();
        var user = await scope.SeedUserAsync();
        await scope.InsertTradeAsync(user.UserId, user.AccountId, "MNQ", new DateOnly(2026, 7, 26));
        await scope.InsertJournalAsync(user.UserId, user.AccountId, "MNQ", new DateOnly(2026, 7, 26));
        await scope.InsertJournalAsync(user.UserId, user.AccountId, "MES", new DateOnly(2026, 7, 26)); // 孤兒
        scope.Backfill(user.UserId);
        (await scope.CountLegacyAsync(user.UserId)).Should().Be(1, "前置：確實有 legacy 列可被 cascade");
        (await scope.TradeJournalsAsync(user.UserId)).Should().ContainSingle();

        await scope.ExecuteAsync("DELETE FROM users WHERE id = @userId;", new { userId = user.UserId });

        (await scope.CountLegacyAsync(user.UserId)).Should().Be(0, "刪使用者後 legacy 不得殘留");
        (await scope.TradeJournalsAsync(user.UserId)).Should().BeEmpty();
    }

    /// <summary>
    /// 單一 transaction 的測試資料範圍：植入、回填、查詢都在同一個 transaction，結束時一律 rollback。
    /// </summary>
    private class DbScope : IAsyncDisposable
    {
        private readonly NpgsqlConnection _connection;
        private readonly NpgsqlTransaction _transaction;

        private DbScope(NpgsqlConnection connection, NpgsqlTransaction transaction)
        {
            _connection = connection;
            _transaction = transaction;
        }

        public static async Task<DbScope> BeginAsync()
        {
            var connectionString = Environment.GetEnvironmentVariable(ConnectionStringVariable);
            if (string.IsNullOrWhiteSpace(connectionString))
            {
                throw new InvalidOperationException($"{ConnectionStringVariable} 未設定，但測試仍被執行。");
            }

            var factory = new NpgsqlConnectionFactory(
                Options.Create(new DatabaseOptions { ConnectionString = connectionString }));
            var connection = await factory.CreateOpenConnectionAsync();
            var transaction = await connection.BeginTransactionAsync();
            return new DbScope(connection, transaction);
        }

        public async ValueTask DisposeAsync()
        {
            await _transaction.RollbackAsync();
            await _transaction.DisposeAsync();
            await _connection.DisposeAsync();
        }

        public void Backfill(params long[] userIds)
            => TradeJournalBackfill.Run(_connection, _transaction, userIds);

        public TradeJournalReconciliation Reconcile(params long[] userIds)
            => TradeJournalBackfill.Reconcile(_connection, _transaction, userIds);

        public Task<int> ExecuteAsync(string sql, object parameters)
            => _connection.ExecuteAsync(sql, parameters, _transaction);

        public async Task<SeededUser> SeedUserAsync()
        {
            var suffix = Guid.NewGuid().ToString("N")[..8];
            var userId = await _connection.ExecuteScalarAsync<long>(
                """
                INSERT INTO users (email, password_hash, display_name, is_admin)
                VALUES (@email, 'not-a-real-hash', 'Backfill Test', false)
                RETURNING id;
                """,
                new { email = $"bf-itest-{suffix}@example.invalid" }, _transaction);

            var platformId = $"bf-p-{suffix}";
            var accountId = $"bf-a-{suffix}";
            await _connection.ExecuteAsync(
                "INSERT INTO platforms (user_id, id, name) VALUES (@userId, @platformId, 'Backfill Firm');",
                new { userId, platformId }, _transaction);
            await _connection.ExecuteAsync(
                """
                INSERT INTO accounts (user_id, id, platform_id, name, plan_size, stage, status, opened_on)
                VALUES (@userId, @accountId, @platformId, 'Backfill Account', 50000, 'Funded', 'Active', DATE '2026-06-01');
                """,
                new { userId, accountId, platformId }, _transaction);

            return new SeededUser(userId, accountId);
        }

        public Task<long> InsertTradeAsync(long userId, string accountId, string symbol, DateOnly tradedOn)
            => _connection.ExecuteScalarAsync<long>(
                """
                INSERT INTO trades
                    (user_id, account_id, symbol, side, entry_price, exit_price, quantity, pnl, traded_on, tags)
                VALUES (@userId, @accountId, @symbol, 'Long', 100, 110, 1, 10, @tradedOn, '{}')
                RETURNING id;
                """,
                new { userId, accountId, symbol, tradedOn }, _transaction);

        public Task<long> InsertJournalAsync(
            long userId,
            string accountId,
            string symbol,
            DateOnly entryDate,
            string notes = "<p>backfill test</p>",
            string[]? emotions = null,
            string mistakes = "[]")
            => _connection.ExecuteScalarAsync<long>(
                """
                INSERT INTO journal_entries (user_id, account_id, symbol, entry_date, notes, emotions, mistakes, updated_at)
                VALUES (@userId, @accountId, @symbol, @entryDate, @notes, @emotions, @mistakes::jsonb, now())
                RETURNING id;
                """,
                new { userId, accountId, symbol, entryDate, notes, emotions = emotions ?? [], mistakes }, _transaction);

        public async Task<IReadOnlyList<CopiedRow>> TradeJournalsAsync(long userId)
            => (await _connection.QueryAsync<CopiedRow>(
                """
                SELECT trade_id AS TradeId, source_journal_entry_id AS SourceJournalEntryId,
                       '' AS AccountId, '' AS Symbol,
                       notes AS Notes, emotions AS Emotions, mistakes::text AS Mistakes
                FROM trade_journals WHERE user_id = @userId ORDER BY trade_id;
                """,
                new { userId }, _transaction)).AsList();

        public async Task<IReadOnlyList<CopiedRow>> LegacyAsync(long userId)
            => (await _connection.QueryAsync<CopiedRow>(
                """
                SELECT 0 AS TradeId, source_journal_entry_id AS SourceJournalEntryId,
                       account_id AS AccountId, symbol AS Symbol,
                       notes AS Notes, emotions AS Emotions, mistakes::text AS Mistakes
                FROM journal_entries_legacy WHERE user_id = @userId ORDER BY id;
                """,
                new { userId }, _transaction)).AsList();

        public Task<int> CountLegacyAsync(long userId)
            => _connection.ExecuteScalarAsync<int>(
                "SELECT count(*) FROM journal_entries_legacy WHERE user_id = @userId;", new { userId }, _transaction);

        public Task<bool> TradeJournalExistsAsync(long tradeId)
            => _connection.ExecuteScalarAsync<bool>(
                "SELECT EXISTS(SELECT 1 FROM trade_journals WHERE trade_id = @tradeId);", new { tradeId }, _transaction);

        /// <summary>
        /// 取得 jsonb 正規化後的文字（比較 jsonb 內容時兩邊都經過同一套正規化）。
        /// </summary>
        public async Task<string> JsonbTextAsync(string json)
            => (await _connection.ExecuteScalarAsync<string>("SELECT (@json::jsonb)::text;", new { json }, _transaction))!;
    }

    private record SeededUser(long UserId, string AccountId);

    /// <summary>
    /// 回填產生的列（<c>trade_journals</c> 或 legacy）。
    /// </summary>
    private class CopiedRow
    {
        public long TradeId { get; init; }

        public long? SourceJournalEntryId { get; init; }

        public string AccountId { get; init; } = string.Empty;

        public string Symbol { get; init; } = string.Empty;

        public string Notes { get; init; } = string.Empty;

        public string[] Emotions { get; init; } = [];

        public string Mistakes { get; init; } = string.Empty;
    }
}
