using Chi.TradeLog.Repositories.DependencyInjection;
using Chi.TradeLog.Repositories.Instruments;
using Dapper;
using FluentAssertions;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace Chi.TradeLog.Tests.Integration;

/// <summary>
/// 驗證 PostgreSQL 上的作品集初始資料。其他整合測試會平行建立一般使用者，
/// 所以只檢查示範身分與旗下資料，全程不修改資料庫。
/// </summary>
public class PortfolioSeedTests
{
    private static NpgsqlConnection CreateConnection() =>
        new(Environment.GetEnvironmentVariable(RequiresTestDatabaseFactAttribute.ConnectionStringVariable));

    /// <summary>
    /// 示範身分唯一、無管理權，且設定的公開登入方式能通過 BCrypt 比對。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task OnlyDemoIdentity_IsReadOnlyAndHasNoAdminRole()
    {
        await using var connection = CreateConnection();
        var demo = await connection.QuerySingleAsync<(string Email, string Name, bool Admin, string Hash)>(
            "SELECT email, display_name, is_admin, password_hash FROM users WHERE is_demo;");
        demo.Email.Should().Be("demo@keel.example");
        demo.Name.Should().Be("Keel Demo");
        demo.Admin.Should().BeFalse();
        BCrypt.Net.BCrypt.Verify("KeelDemo2026!", demo.Hash).Should().BeTrue();
    }

    /// <summary>
    /// 公開目錄只列出台股 ETF，保留代號前導零。手續費按筆收取，不內建每股費用。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task PortfolioCatalog_ExposesOnlySixTaiwanEtfs()
    {
        await using var connection = CreateConnection();
        await using var provider = new ServiceCollection()
            .AddDatabaseInfrastructure(connection.ConnectionString, portfolio: true)
            .BuildServiceProvider();
        await using var scope = provider.CreateAsyncScope();
        var repository = scope.ServiceProvider.GetRequiredService<IInstrumentRepository>();
        var funds = await repository.GetAllAsync();
        funds.Select(fund => (fund.Symbol, fund.Name)).Should().Equal(
            ("0050", "元大台灣50"), ("0056", "元大高股息"), ("006208", "富邦台50"),
            ("00692", "富邦公司治理"), ("00713", "元大台灣高息低波"), ("00878", "國泰永續高股息"));
        funds.Should().OnlyContain(fund => fund.PointValue == 1m && fund.TickSize == 0.01m && fund.RoundTripFee == 0m);

        var prices = await connection.QueryAsync<(string Symbol, decimal Price)>("""
            SELECT DISTINCT symbol, exit_price FROM trades t JOIN users u ON t.user_id = u.id
            WHERE u.is_demo ORDER BY symbol;
            """);
        prices.Should().Equal(("0050", 68.50m), ("0056", 37.60m), ("006208", 132.40m),
            ("00692", 54.30m), ("00713", 51.80m), ("00878", 22.10m));
    }

    /// <summary>
    /// 兩個長期持有組合不附帶方案金額或其他帳戶金流。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task Accounts_SeparateCoreAndIncomeWithoutPlanOrTransactions()
    {
        await using var connection = CreateConnection();
        var accounts = await connection.QueryAsync<(string Id, string Name, string Platform, decimal? Plan)>("""
            SELECT a.id, a.name, p.name, a.plan_size
            FROM users u JOIN accounts a ON a.user_id = u.id
            JOIN platforms p ON p.user_id = a.user_id AND p.id = a.platform_id
            WHERE u.is_demo ORDER BY a.id;
            """);
        accounts.Should().Equal(("demo-atlas", "Market Core", "Long-term", null),
            ("demo-orbit", "Dividend Plan", "Income", null));
        var transactions = await connection.ExecuteScalarAsync<int>("""
            SELECT count(*) FROM account_transactions a JOIN users u ON u.id = a.user_id WHERE u.is_demo;
            """);
        transactions.Should().Be(0);

        var tags = await connection.QueryAsync<string>("""
            SELECT g.name FROM tags g JOIN users u ON u.id = g.user_id WHERE u.is_demo;
            """);
        tags.Should().BeEquivalentTo(["dca", "rebalance", "reinvest", "top-up"]);
    }

    /// <summary>
    /// 從台灣建立日推算最近的平日，逐帳戶核對 60 週的持有批次、手續費與未實現損益。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task BothAccounts_HoldWeeklyLotsWithCorrectValuations()
    {
        await using var connection = CreateConnection();
        var rows = await connection.QueryAsync<(string Account, long Lots, int[] Offsets, string[] Symbols,
            long Gains, long Losses, long Invalid)>("""
            WITH demo AS (
                SELECT id, (created_at AT TIME ZONE 'Asia/Taipei')::date AS today FROM users WHERE is_demo
            )
            SELECT t.account_id, count(*),
                   array_agg(DISTINCT today - greatest(extract(isodow FROM today)::int - 5, 0) - t.traded_on),
                   array_agg(DISTINCT t.symbol::text),
                   count(*) FILTER (WHERE t.pnl > 0), count(*) FILTER (WHERE t.pnl < 0),
                   count(*) FILTER (WHERE t.side <> 'Long' OR t.entry_price <= 0 OR t.quantity < 1
                       OR t.charges IS DISTINCT FROM 1 OR t.pnl_source IS DISTINCT FROM 'calculated'
                       OR t.pnl IS DISTINCT FROM round((t.exit_price - t.entry_price) * t.quantity - 1, 2)
                       OR t.closed_at IS NOT NULL OR t.holding_minutes IS NOT NULL
                       OR (t.opened_at AT TIME ZONE 'Asia/Taipei')::date IS DISTINCT FROM t.traded_on
                       OR extract(hour FROM t.opened_at AT TIME ZONE 'Asia/Taipei') <> 10
                       OR cardinality(t.tags) <> 1 OR t.tags[1] NOT IN ('dca','rebalance','reinvest','top-up'))
            FROM demo d JOIN trades t ON t.user_id = d.id
            GROUP BY t.account_id;
            """);
        rows.Select(row => row.Account).Should().BeEquivalentTo(["demo-atlas", "demo-orbit"]);
        foreach (var row in rows)
        {
            var core = row.Account == "demo-atlas";
            row.Lots.Should().Be(core ? 100 : 60);
            row.Symbols.Should().BeEquivalentTo(core ? new[] { "0050", "006208", "00692" } : ["0056", "00878", "00713"]);
            row.Offsets.Should().BeEquivalentTo(Enumerable.Range(0, 60).Select(week => week * 7));
            row.Gains.Should().BePositive();
            row.Losses.Should().BePositive();
            row.Invalid.Should().Be(0);
        }

        var recent = await connection.QueryAsync<decimal>("""
            SELECT t.pnl FROM trades t JOIN users u ON t.user_id = u.id
            WHERE u.is_demo ORDER BY traded_on DESC, t.id DESC LIMIT 3;
            """);
        recent.Should().Contain(amount => amount < 0).And.Contain(amount => amount > 0);
    }

    /// <summary>
    /// 每篇心得都能對到當日投入，最近一篇包含定期定額，保留情緒與檢討供行為分析使用。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task FictionalNotes_CoverRecentSessionsAndBehaviorReportsWithoutImages()
    {
        await using var connection = CreateConnection();
        var summaries = (await connection.QueryAsync<(string Notes, string Mood, bool HasLot)>("""
            SELECT s.notes, s.mood, EXISTS (
                SELECT FROM trades t WHERE t.user_id = s.user_id AND t.traded_on = s.entry_date)
            FROM daily_summaries s JOIN users u ON s.user_id = u.id
            WHERE u.is_demo ORDER BY s.entry_date DESC;
            """)).ToArray();
        summaries.Should().HaveCount(10);
        summaries[0].Notes.Should().Contain("定期定額");
        summaries.Count(item => item.Notes.Contains("定期定額")).Should().BeGreaterThan(1);
        foreach (var item in summaries)
        {
            item.HasLot.Should().BeTrue();
            item.Notes.Should().NotBeNullOrWhiteSpace().And.NotContainEquivalentOf("<img");
            item.Mood.Should().BeOneOf("Patient", "Calm", "Confident");
        }

        var journals = await connection.QueryAsync<(string Notes, string[] Emotions, bool Mistake)>("""
            SELECT j.notes, j.emotions, j.mistakes @> '[{"checked":true}]'::jsonb
            FROM trade_journals j JOIN users u ON j.user_id = u.id
            JOIN trades t ON t.id = j.trade_id AND t.user_id = j.user_id
            WHERE u.is_demo;
            """);
        journals.Should().HaveCount(22).And.Contain(item => item.Mistake);
        foreach (var item in journals)
        {
            item.Notes.Should().NotBeNullOrWhiteSpace().And.NotContainEquivalentOf("<img");
            item.Emotions.Should().ContainSingle().Which.Should().BeOneOf("Patient", "Calm", "Confident");
        }
    }
}
