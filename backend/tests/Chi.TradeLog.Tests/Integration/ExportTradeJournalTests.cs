using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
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
/// 全資料匯出的交易筆記（<c>GET /api/export</c> 的 <c>journals[]</c>）端到端測試
/// （**需要真實 PostgreSQL，且已套用 Migration 0029**；逐筆交易筆記計畫 S2）。
/// <para>
/// <b>為什麼要真實資料庫</b>：<see cref="ExportEndpointTests"/> 用替身驗組裝邏輯與 Controller 的範圍，
/// 但匯出 SQL（<c>trade_journals</c> join <c>trades</c>，兩邊帶 <c>user_id</c>）的租戶條件與
/// 「不 union 凍結表／legacy」只能在真實 schema 上證明。
/// </para>
/// <para>
/// 測試自建並清掉自己的資料（使用者 email 前綴 <c>export-tj-itest-</c>；刪使用者即 cascade 清空）。
/// </para>
/// </summary>
public class ExportTradeJournalTests : IDisposable
{
    private const string ConnectionStringVariable = RequiresTestDatabaseFactAttribute.ConnectionStringVariable;

    private ExportApiFactory? _apiFactory;

    public ExportTradeJournalTests()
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

    /// <summary>
    /// 以同日不同使用者驗證資料歸屬，封存帳戶與無交易日的完整 HTML 都要進入備份。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task Export_IncludesOwnArchivedLedgerAndUntradedDayWithUntruncatedNotes()
    {
        var db = CreateFactory();
        Fixture? a = null;
        Fixture? b = null;
        try
        {
            a = await SeedAsync(db);
            b = await SeedAsync(db);
            var notes = $"<p>{new string('文', 180)}</p><img src=\"data:image/png;base64,AA==\">";
            await using var connection = await db.CreateOpenConnectionAsync();
            foreach (var owner in new[] { a, b })
            {
                await connection.ExecuteAsync(
                    """
                    UPDATE accounts SET archived_at = now() WHERE user_id = @UserId AND id = @AccountId;
                    INSERT INTO account_transactions (user_id, account_id, type, amount, occurred_on, note)
                    VALUES (@UserId, @AccountId, 'eval_fee', -12.34, '2026-12-10', @AccountId);
                    INSERT INTO daily_summaries (user_id, entry_date, mood, notes)
                    VALUES (@UserId, '2026-12-11', 'Calm', @Notes);
                    """,
                    new { owner.UserId, owner.AccountId, Notes = owner == a ? notes : "other-user" });
            }
            var response = await GetExportAsync(a.UserId);
            response.EnsureSuccessStatusCode();
            var json = await response.Content.ReadFromJsonAsync<JsonElement>();
            json.TryGetProperty("transactions", out var transactions).Should().BeTrue();
            var ledger = transactions.EnumerateArray().Single();
            ledger.GetProperty("accountId").GetString().Should().Be(a.AccountId);
            ledger.GetProperty("amount").GetDecimal().Should().Be(-12.34m);
            ledger.GetProperty("note").GetString().Should().Be(a.AccountId);
            var day = json.GetProperty("dailySummaries").EnumerateArray().Single();
            day.GetProperty("entryDate").GetString().Should().Be("2026-12-11");
            day.GetProperty("mood").GetString().Should().Be("Calm");
            day.GetProperty("notes").GetString().Should().Be(notes);
            json.GetProperty("formatVersion").GetInt32().Should().BeGreaterThan(1);
            foreach (var key in new[] { "trades", "journals", "dailySummaries", "transactions" })
            {
                json.GetProperty("counts").GetProperty(key).GetInt32().Should().Be(json.GetProperty(key).GetArrayLength());
            }
        }
        finally
        {
            await CleanupAsync(db, a);
            await CleanupAsync(db, b);
        }
    }

    /// <summary>
    /// A、B 兩位使用者各有筆記：A 的匯出**只含 A 的**；同鍵（同帳戶／商品／日）3 筆交易各自帶到**自己的**筆記；
    /// 凍結的 <c>journal_entries</c> 與 <c>journal_entries_legacy</c> 的內容一概不出現。
    /// <para>
    /// mutation 驗證（見交付回報）：把匯出查詢（<c>TradeJournalRepository.SelectAllByUserSql</c>）的
    /// <c>user_id</c> 條件全部拿掉時，B 的筆記會出現在 A 的匯出 → 本測試紅。
    /// 只拿掉其中一側（<c>tj.user_id</c> 或 <c>t.user_id</c>）是**等價 mutant**：join 條件
    /// <c>t.user_id = tj.user_id</c> 讓兩側互相推得，且複合外鍵 <c>(user_id, trade_id) → trades(user_id, id)</c>
    /// 保證每一列兩者本來就相等，資料上不存在能區分的形狀。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task Export_ContainsOnlyOwnTradeJournals_EachTradeWithItsOwnNote_NoFrozenOrLegacy()
    {
        var db = CreateFactory();
        Fixture? a = null;
        Fixture? b = null;
        try
        {
            a = await SeedAsync(db);
            b = await SeedAsync(db);
            var date = new DateOnly(2026, 7, 20);

            // A：同鍵 3 筆交易，各自一篇不同筆記；另一筆沒有筆記。
            var t1 = await InsertTradeAsync(db, a.UserId, a.AccountId, "MNQ", date);
            var t2 = await InsertTradeAsync(db, a.UserId, a.AccountId, "MNQ", date);
            var t3 = await InsertTradeAsync(db, a.UserId, a.AccountId, "MNQ", date);
            var noNote = await InsertTradeAsync(db, a.UserId, a.AccountId, "MES", date);
            await PutTradeJournalAsync(a.UserId, t1, "<p>A 第一筆的筆記</p>", "Calm");
            await PutTradeJournalAsync(a.UserId, t2, "<p>A 第二筆的筆記</p>", "FOMO");
            await PutTradeJournalAsync(a.UserId, t3, "<p>A 第三筆的筆記</p>");

            // A：同鍵的凍結舊日記（未回填、無承接關係）與 legacy 孤兒——都不得出現在匯出。
            var frozenId = await InsertFrozenJournalAsync(db, a.UserId, a.AccountId, "MNQ", date, "<p>A 的凍結舊日記</p>");
            await InsertLegacyAsync(db, a.UserId, a.AccountId, "MGC", date, "<p>A 的 legacy 孤兒</p>", frozenId);

            // B：自己的交易與筆記。
            var tb = await InsertTradeAsync(db, b.UserId, b.AccountId, "MNQ", date);
            await PutTradeJournalAsync(b.UserId, tb, "<p>B 的私密筆記</p>");

            var response = await GetExportAsync(a.UserId);

            response.StatusCode.Should().Be(HttpStatusCode.OK);
            var raw = await response.Content.ReadAsStringAsync();
            var export = System.Text.Json.JsonSerializer.Deserialize<ExportResponse>(
                raw, new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web))!;

            // 先確認匯出真的有內容（否則 NotContain 類斷言會 vacuously 通過）。
            export.Trades.Select(t => t.Id).Should().BeEquivalentTo(
                new[] { t1, t2, t3, noNote }.Select(id => id.ToString()));

            var byTrade = export.Journals.ToDictionary(j => j.TradeId);
            byTrade.Keys.Should().BeEquivalentTo(new[] { t1, t2, t3 }.Select(id => id.ToString()),
                "一筆交易至多一篇；沒有筆記的交易不出現；別人的筆記不出現");
            byTrade[t1.ToString()].Notes.Should().Be("<p>A 第一筆的筆記</p>");
            byTrade[t1.ToString()].Emotions.Should().Equal("Calm");
            byTrade[t2.ToString()].Notes.Should().Be("<p>A 第二筆的筆記</p>");
            byTrade[t2.ToString()].Emotions.Should().Equal("FOMO");
            byTrade[t3.ToString()].Notes.Should().Be("<p>A 第三筆的筆記</p>");
            export.Journals.Should().OnlyContain(j =>
                j.AccountId == a.AccountId && j.Symbol == "MNQ" && j.Date == "2026-07-20");

            raw.Should().NotContain("B 的私密筆記", "另一位使用者的筆記絕不能出現在本人的匯出");
            export.Journals.Should().NotContain(j => j.TradeId == tb.ToString());
            raw.Should().NotContain("凍結舊日記", "匯出不得 union journal_entries");
            raw.Should().NotContain("legacy 孤兒", "匯出不得 union journal_entries_legacy");
        }
        finally
        {
            await CleanupAsync(db, a);
            await CleanupAsync(db, b);
        }
    }

    /// <summary>
    /// 筆記的帳戶／商品／日期**由交易導出**：編輯交易（改帳戶＋商品＋日期）後，匯出的那篇筆記跟著新值走，
    /// 且仍以同一 <c>tradeId</c> 對回該交易、內容不變。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task Export_JournalKeyFields_AreDerivedFromTrade_AfterTradeEdit()
    {
        var db = CreateFactory();
        Fixture? a = null;
        try
        {
            a = await SeedAsync(db);
            var accountB = await InsertSecondAccountAsync(db, a.UserId);
            var tradeId = await InsertTradeAsync(db, a.UserId, a.AccountId, "MNQ", new DateOnly(2026, 7, 20));
            await PutTradeJournalAsync(a.UserId, tradeId, "<p>跟著交易走的筆記</p>");

            var edit = await SendAsync(a.UserId, HttpMethod.Put, $"/api/trades/{tradeId}", new Dictionary<string, object?>
            {
                ["accountId"] = accountB,
                ["sym"] = "MES",
                ["side"] = "Long",
                ["entry"] = 100m,
                ["exit"] = 110m,
                ["qty"] = 1,
                ["date"] = "2026-07-23",
                ["tags"] = Array.Empty<string>(),
            });
            edit.StatusCode.Should().Be(HttpStatusCode.OK, "前置：編輯交易成功");

            var export = await (await GetExportAsync(a.UserId)).Content.ReadFromJsonAsync<ExportResponse>();

            var journal = export!.Journals.Should().ContainSingle().Subject;
            journal.TradeId.Should().Be(tradeId.ToString());
            journal.AccountId.Should().Be(accountB);
            journal.Symbol.Should().Be("MES");
            journal.Date.Should().Be("2026-07-23");
            journal.Notes.Should().Be("<p>跟著交易走的筆記</p>");
        }
        finally
        {
            await CleanupAsync(db, a);
        }
    }

    /// <summary>
    /// 「匯出查詢單側拿掉 <c>user_id</c> 是等價 mutant」這個論證的前提：資料層**不可能**存在
    /// 「筆記的 user_id ≠ 交易擁有者」的列——複合外鍵 <c>fk_trade_journals_trade</c>
    /// <c>(user_id, trade_id) → trades (user_id, id)</c> 會擋下（23503）。
    /// <para>
    /// 有人把複合外鍵改回單欄外鍵時本測試紅，屆時匯出查詢兩側的 <c>user_id</c> 不再互為備援，
    /// 必須重新評估匯出的租戶測試形狀。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task CompositeForeignKey_RejectsTradeJournalWhoseUserIsNotTheTradeOwner()
    {
        var db = CreateFactory();
        Fixture? a = null;
        Fixture? b = null;
        try
        {
            a = await SeedAsync(db);
            b = await SeedAsync(db);
            var tradeA = await InsertTradeAsync(db, a.UserId, a.AccountId, "MNQ", new DateOnly(2026, 7, 20));

            await using var connection = await db.CreateOpenConnectionAsync();
            var insert = async () => await connection.ExecuteAsync(
                """
                INSERT INTO trade_journals (trade_id, user_id, notes, emotions, mistakes, updated_at)
                VALUES (@tradeId, @userId, '<p>錯綁</p>', '{}', '[]', now());
                """,
                new { tradeId = tradeA, userId = b.UserId });

            (await insert.Should().ThrowAsync<Npgsql.PostgresException>())
                .Which.SqlState.Should().Be("23503");
        }
        finally
        {
            await CleanupAsync(db, a);
            await CleanupAsync(db, b);
        }
    }

    // ---------------------------------------------------------------------
    // 基礎設施
    // ---------------------------------------------------------------------

    private Task<HttpResponseMessage> GetExportAsync(long userId)
        => SendAsync(userId, HttpMethod.Get, "/api/export");

    private async Task PutTradeJournalAsync(long userId, long tradeId, string notes, params string[] emotions)
    {
        var response = await SendAsync(userId, HttpMethod.Put, $"/api/journal/trades/{tradeId}", new Dictionary<string, object?>
        {
            ["notes"] = notes,
            ["emotions"] = emotions,
            ["mistakes"] = Array.Empty<object>(),
        });
        response.StatusCode.Should().Be(HttpStatusCode.NoContent, "前置：交易筆記寫入成功");
    }

    /// <summary>
    /// 以 <c>X-Test-User</c> 指定身分送出請求。
    /// </summary>
    private async Task<HttpResponseMessage> SendAsync(
        long userId, HttpMethod method, string path, Dictionary<string, object?>? body = null)
    {
        _apiFactory ??= new ExportApiFactory();
        var client = _apiFactory.CreateClient();
        var request = new HttpRequestMessage(method, path);
        if (body is not null)
        {
            request.Content = JsonContent.Create(body);
        }
        request.Headers.Add(HeaderUserTestAuthHandler.UserHeader, userId.ToString());
        return await client.SendAsync(request);
    }

    /// <summary>
    /// 以真實資料庫為後端、以標頭指定身分的應用程式實例（repository 一律用真的）。
    /// 環境設為 <c>Testing</c> 只為了略過啟動時的 migration（schema 須事先套用到 0029）。
    /// </summary>
    private class ExportApiFactory : WebApplicationFactory<ReferenceProgram>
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
            VALUES (@email, 'not-a-real-hash', 'Export Journal Test', false)
            RETURNING id;
            """,
            new { email = $"export-tj-itest-{suffix}@example.invalid" });

        var platformId = $"xtj-p-{suffix}";
        var accountId = $"xtj-a-{suffix}";
        await connection.ExecuteAsync(
            "INSERT INTO platforms (user_id, id, name) VALUES (@userId, @platformId, 'Export Journal Firm');",
            new { userId, platformId });
        await connection.ExecuteAsync(
            """
            INSERT INTO accounts (user_id, id, platform_id, name, plan_size, stage, status, opened_on)
            VALUES (@userId, @accountId, @platformId, 'Export Journal Account', 50000, 'Funded', 'Active', DATE '2026-06-01');
            """,
            new { userId, accountId, platformId });

        return new Fixture(userId, accountId);
    }

    private static async Task<string> InsertSecondAccountAsync(IDbConnectionFactory factory, long userId)
    {
        var suffix = Guid.NewGuid().ToString("N")[..8];
        var platformId = $"xtj-p2-{suffix}";
        var accountId = $"xtj-a2-{suffix}";

        await using var connection = await factory.CreateOpenConnectionAsync();
        await connection.ExecuteAsync(
            "INSERT INTO platforms (user_id, id, name) VALUES (@userId, @platformId, 'Export Journal Firm 2');",
            new { userId, platformId });
        await connection.ExecuteAsync(
            """
            INSERT INTO accounts (user_id, id, platform_id, name, plan_size, stage, status, opened_on)
            VALUES (@userId, @accountId, @platformId, 'Export Journal Account 2', 50000, 'Funded', 'Active', DATE '2026-06-01');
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

    /// <summary>
    /// 插入一列凍結的舊日記（<c>journal_entries</c>），不跑回填——模擬「沒有承接關係的舊表殘留」。
    /// </summary>
    private static async Task<long> InsertFrozenJournalAsync(
        IDbConnectionFactory factory, long userId, string accountId, string symbol, DateOnly entryDate, string notes)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<long>(
            """
            INSERT INTO journal_entries (user_id, account_id, symbol, entry_date, notes, emotions, mistakes, updated_at)
            VALUES (@userId, @accountId, @symbol, @entryDate, @notes, '{}', '[]', now())
            RETURNING id;
            """,
            new { userId, accountId, symbol, entryDate, notes });
    }

    /// <summary>
    /// 插入一列 legacy 孤兒副本（<c>journal_entries_legacy</c>）。
    /// </summary>
    private static async Task InsertLegacyAsync(
        IDbConnectionFactory factory, long userId, string accountId, string symbol, DateOnly entryDate,
        string notes, long sourceJournalEntryId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        await connection.ExecuteAsync(
            """
            INSERT INTO journal_entries_legacy
                (user_id, account_id, symbol, entry_date, notes, emotions, mistakes, updated_at, source_journal_entry_id)
            VALUES (@userId, @accountId, @symbol, @entryDate, @notes, '{}', '[]', now(), @sourceJournalEntryId);
            """,
            new { userId, accountId, symbol, entryDate, notes, sourceJournalEntryId });
    }

    private static async Task CleanupAsync(IDbConnectionFactory factory, Fixture? fixture)
    {
        if (fixture is null)
        {
            return;
        }

        await using var connection = await factory.CreateOpenConnectionAsync();
        // 刪使用者即連鎖刪除其平台／帳戶／交易／交易筆記／舊日記／legacy。
        await connection.ExecuteAsync("DELETE FROM users WHERE id = @userId;", new { userId = fixture.UserId });
    }

    private record Fixture(long UserId, string AccountId);

    /// <summary>
    /// 匯出回應（只取測試需要的欄位）。
    /// </summary>
    private class ExportResponse
    {
        public List<TradeResponse> Trades { get; init; } = [];

        public List<JournalResponse> Journals { get; init; } = [];
    }

    /// <summary>
    /// 匯出的交易（只取 id）。
    /// </summary>
    private class TradeResponse
    {
        public string Id { get; init; } = string.Empty;
    }

    /// <summary>
    /// 匯出的交易筆記（日期以字串比對序列化格式）。
    /// </summary>
    private class JournalResponse
    {
        public string TradeId { get; init; } = string.Empty;

        public string AccountId { get; init; } = string.Empty;

        public string Symbol { get; init; } = string.Empty;

        public string Date { get; init; } = string.Empty;

        public string Notes { get; init; } = string.Empty;

        public List<string> Emotions { get; init; } = [];
    }
}
