using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Repositories.Data;
using Chi.TradeLog.Repositories.Trades;
using Dapper;
using FluentAssertions;
using Microsoft.Extensions.Options;
using Xunit;

namespace Chi.TradeLog.Tests.Integration;

/// <summary>
/// 平均虧損（R 值分母）的整合測試（**需要真實 PostgreSQL**）。
/// <para>
/// <b>為什麼必須打真實資料庫</b>：這是聚合查詢，正確性完全在 SQL 裡。用替身測等於我把
/// 同一段邏輯用 C# 再寫一次然後驗自己——尤其**少了 <c>WHERE user_id</c> 時，
/// 回傳的數字看起來完全正常**（不報錯、不是 0、欄位也不會少），只有拿真實的多使用者資料
/// 跑過才看得出來。
/// </para>
/// </summary>
public class TradeAverageLossTests
{
    private const string ConnectionStringVariable = RequiresTestDatabaseFactAttribute.ConnectionStringVariable;

    public TradeAverageLossTests()
    {
        SqlMapper.AddTypeHandler(new DateOnlyTypeHandler());
    }

    /// <summary>
    /// 只計虧損交易（<c>pnl &lt; 0</c>）的絕對值平均；獲利與 <c>pnl = 0</c> 都不列入。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task AveragesOnlyLosingTrades_UsingAbsoluteValues()
    {
        var factory = CreateFactory();
        Fixture? fx = null;
        try
        {
            fx = await SeedAsync(factory);
            await InsertTradeAsync(factory, fx, pnl: -100m);
            await InsertTradeAsync(factory, fx, pnl: -300m);
            await InsertTradeAsync(factory, fx, pnl: 500m);   // 獲利：不列入
            await InsertTradeAsync(factory, fx, pnl: 0m);     // 打平：既非虧損也非獲利，不列入

            var (averageLoss, losingCount) = await new TradeRepository(factory).GetAverageLossAsync(fx.UserId);

            losingCount.Should().Be(2);
            averageLoss.Should().Be(200m, "(100 + 300) / 2，取絕對值");
        }
        finally
        {
            await CleanupAsync(factory, fx);
        }
    }

    /// <summary>
    /// 一筆虧損都沒有 → <c>null</c>，**不是 0、不是 1**。
    /// 讓「沒有依據」在型別上可見，呼叫端不可能不小心拿它當分母。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task ReturnsNull_WhenUserHasNoLosingTrades()
    {
        var factory = CreateFactory();
        Fixture? fx = null;
        try
        {
            fx = await SeedAsync(factory);
            await InsertTradeAsync(factory, fx, pnl: 250m);
            await InsertTradeAsync(factory, fx, pnl: 0m);

            var (averageLoss, losingCount) = await new TradeRepository(factory).GetAverageLossAsync(fx.UserId);

            losingCount.Should().Be(0);
            averageLoss.Should().BeNull("沒有虧損就沒有分母；回 0 會讓呼叫端除以零，回任何其他數字都是編造的");
        }
        finally
        {
            await CleanupAsync(factory, fx);
        }
    }

    /// <summary>
    /// <b>多租戶鐵律</b>：別人的虧損不得混進本人的平均。
    /// <para>
    /// 這是本檔最重要的一條。聚合查詢少了 <c>WHERE user_id</c> 時**不會有任何異常徵兆**——
    /// 仍然回傳一個合理範圍的數字。兩位使用者的虧損刻意取差距極大的值（-100 vs -9000），
    /// 讓「混進來」與「沒混進來」的結果不可能因為湊巧而相同。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task NeverMixesAnotherUsersLosses()
    {
        var factory = CreateFactory();
        Fixture? mine = null;
        Fixture? theirs = null;
        try
        {
            mine = await SeedAsync(factory);
            theirs = await SeedAsync(factory);

            await InsertTradeAsync(factory, mine, pnl: -100m);
            await InsertTradeAsync(factory, mine, pnl: -100m);
            // 另一位使用者的巨額虧損——若 WHERE user_id 漏掉，平均會被拉高到 3066.67
            await InsertTradeAsync(factory, theirs, pnl: -9000m);

            var repository = new TradeRepository(factory);

            var (myAverage, myCount) = await repository.GetAverageLossAsync(mine.UserId);
            myCount.Should().Be(2, "只能看到自己的兩筆虧損");
            myAverage.Should().Be(100m, "別人的 -9000 不得混入");

            var (theirAverage, theirCount) = await repository.GetAverageLossAsync(theirs.UserId);
            theirCount.Should().Be(1);
            theirAverage.Should().Be(9000m, "反向也要成立：我的虧損不得混進別人的平均");
        }
        finally
        {
            await CleanupAsync(factory, mine);
            await CleanupAsync(factory, theirs);
        }
    }

    /// <summary>
    /// 範圍是**全部帳戶**：同一使用者的不同帳戶都要算進同一個分母。
    /// 這正是分母放在後端的原因——前端畫面上的交易是依選取帳戶篩選過的。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task SpansAllAccountsOfTheUser()
    {
        var factory = CreateFactory();
        Fixture? fx = null;
        try
        {
            fx = await SeedAsync(factory);
            var secondAccount = await AddAccountAsync(factory, fx);

            await InsertTradeAsync(factory, fx, pnl: -100m);
            await InsertTradeAsync(factory, fx, pnl: -500m, accountIdOverride: secondAccount);

            var (averageLoss, losingCount) = await new TradeRepository(factory).GetAverageLossAsync(fx.UserId);

            losingCount.Should().Be(2, "跨帳戶都要算進來");
            averageLoss.Should().Be(300m);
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
            VALUES (@email, 'not-a-real-hash', 'Average Loss Test', false)
            RETURNING id;
            """,
            new { email = $"avg-itest-{suffix}@example.invalid" });

        var platformId = $"avg-p-{suffix}";
        var accountId = $"avg-a-{suffix}";

        await connection.ExecuteAsync(
            "INSERT INTO platforms (user_id, id, name) VALUES (@userId, @platformId, 'Avg Test Firm');",
            new { userId, platformId });
        await connection.ExecuteAsync(
            """
            INSERT INTO accounts (user_id, id, platform_id, name, plan_size, stage, status, opened_on)
            VALUES (@userId, @accountId, @platformId, 'Avg Test Account', 50000, 'Funded', 'Active', DATE '2026-06-01');
            """,
            new { userId, accountId, platformId });

        return new Fixture(userId, platformId, accountId);
    }

    private static async Task<string> AddAccountAsync(IDbConnectionFactory factory, Fixture fixture)
    {
        var accountId = $"avg-a2-{Guid.NewGuid():N}"[..16];
        await using var connection = await factory.CreateOpenConnectionAsync();
        await connection.ExecuteAsync(
            """
            INSERT INTO accounts (user_id, id, platform_id, name, plan_size, stage, status, opened_on)
            VALUES (@userId, @accountId, @platformId, 'Avg Second Account', 50000, 'Funded', 'Active', DATE '2026-06-01');
            """,
            new { userId = fixture.UserId, accountId, platformId = fixture.PlatformId });
        return accountId;
    }

    private static async Task InsertTradeAsync(
        IDbConnectionFactory factory, Fixture fixture, decimal pnl, string? accountIdOverride = null)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        await connection.ExecuteAsync(
            """
            INSERT INTO trades
                (user_id, account_id, symbol, side, entry_price, exit_price, quantity,
                 pnl, traded_on, tags)
            VALUES (@userId, @accountId, 'MNQ', 'Long', 100, 110, 1, @pnl, DATE '2026-07-20', '{}');
            """,
            new { userId = fixture.UserId, accountId = accountIdOverride ?? fixture.AccountId, pnl });
    }

    private static async Task CleanupAsync(IDbConnectionFactory factory, Fixture? fixture)
    {
        if (fixture is null)
        {
            return;
        }

        await using var connection = await factory.CreateOpenConnectionAsync();
        await connection.ExecuteAsync("DELETE FROM users WHERE id = @userId;", new { userId = fixture.UserId });
    }

    private record Fixture(long UserId, string PlatformId, string AccountId);
}
