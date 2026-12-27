using Dapper;
using FluentAssertions;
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
    /// 以建立日為基準核對月曆與上週週報。每筆損益從實際價差、方向、點值與費用獨立重算。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task BothAccounts_HaveRecentTradesWithCorrectDurationsAndNetAmounts()
    {
        await using var connection = CreateConnection();
        var rows = await connection.QueryAsync<(string Account, long Days, long ThisMonth, long LastMonth,
            long LastWeek, long Invalid)>("""
            WITH demo AS (
                SELECT id, created_at::date AS as_of,
                       date_trunc('month', created_at)::date AS month_start,
                       date_trunc('week', created_at)::date AS monday
                FROM users WHERE is_demo
            )
            SELECT t.account_id, count(DISTINCT traded_on),
                   count(*) FILTER (WHERE traded_on >= month_start),
                   count(*) FILTER (WHERE traded_on >= month_start - interval '1 month' AND traded_on < month_start),
                   count(*) FILTER (WHERE traded_on >= monday - 7 AND traded_on < monday),
                   count(*) FILTER (WHERE traded_on > as_of OR t.pnl_source IS DISTINCT FROM 'calculated'
                       OR i.symbol IS NULL OR t.charges IS DISTINCT FROM i.round_trip_fee * t.quantity
                       OR t.pnl IS DISTINCT FROM round((t.exit_price - t.entry_price)
                           * CASE t.side WHEN 'Long' THEN 1 ELSE -1 END * i.point_value * t.quantity - t.charges, 2)
                       OR t.closed_at IS NULL OR t.opened_at IS NULL OR t.closed_at <= t.opened_at
                       OR t.holding_minutes IS DISTINCT FROM extract(epoch FROM t.closed_at - t.opened_at) / 60)
            FROM demo d JOIN trades t ON t.user_id = d.id
            LEFT JOIN instruments i ON i.symbol = t.symbol
            GROUP BY t.account_id;
            """);
        rows.Select(row => row.Account).Should().BeEquivalentTo(["demo-atlas", "demo-orbit"]);
        foreach (var row in rows)
        {
            row.Days.Should().Be(60);
            row.ThisMonth.Should().BePositive();
            row.LastMonth.Should().BePositive();
            row.LastWeek.Should().BePositive();
            row.Invalid.Should().Be(0);
        }
    }

    /// <summary>
    /// 逐筆筆記與每日總結都能對到交易，包含供行為分析使用的情緒和錯誤項目，不含圖片。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task FictionalNotes_CoverRecentSessionsAndBehaviorReportsWithoutImages()
    {
        await using var connection = CreateConnection();
        var result = await connection.QuerySingleAsync<(long Summaries, long Journals, long Mistakes, long Images)>("""
            WITH demo AS (SELECT id FROM users WHERE is_demo),
            notes AS (
                SELECT true AS daily, s.notes, false AS mistake
                FROM daily_summaries s JOIN demo d ON s.user_id = d.id
                WHERE s.mood IS NOT NULL AND EXISTS (
                    SELECT FROM trades t WHERE t.user_id = s.user_id AND t.traded_on = s.entry_date)
                UNION ALL
                SELECT false, j.notes, j.mistakes @> '[{"checked":true}]'::jsonb
                FROM trade_journals j JOIN demo d ON j.user_id = d.id
                JOIN trades t ON t.id = j.trade_id AND t.user_id = j.user_id
                WHERE cardinality(j.emotions) > 0
            )
            SELECT count(*) FILTER (WHERE daily), count(*) FILTER (WHERE NOT daily),
                   count(*) FILTER (WHERE mistake), count(*) FILTER (WHERE notes ILIKE '%<img%')
            FROM notes WHERE length(trim(notes)) > 0;
            """);
        result.Summaries.Should().Be(10);
        result.Journals.Should().BeGreaterThan(10);
        result.Mistakes.Should().BePositive();
        result.Images.Should().Be(0);
    }
}
