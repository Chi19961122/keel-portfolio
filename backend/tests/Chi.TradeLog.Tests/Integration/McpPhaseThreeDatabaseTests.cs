using System.Security.Claims;
using System.Text.Json;
using Chi.TradeLog.Api.Mcp;
using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Repositories.Data;
using Dapper;
using FluentAssertions;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Chi.TradeLog.Tests.Integration;

/// <summary>
/// MCP 第三階段工具走真實的 Service、Repository 與 PostgreSQL（**需要真實資料庫**）：
/// 逐筆筆記先新增後追加（要確認碼）、修改交易保留或重算損益。單元測試用的是假服務，
/// 這裡驗證與 <c>TradeService</c> 損益規則、筆記消毒和資料表的實際組合。
/// 測試自建並清掉自己的使用者（email 前綴 <c>mcp3-itest-</c>）。
/// </summary>
public class McpPhaseThreeDatabaseTests
{
    /// <summary>
    /// 逐筆筆記：空白時直接寫入；已有內容時第一次只預覽，帶確認碼才追加，資料庫內容正確。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task TradeJournal_CreateThenConfirmedAppend()
    {
        using var factory = new DatabaseFactory();
        var (userId, tradeId) = await SeedAsync(factory);
        try
        {
            using var scope = factory.Services.CreateScope();
            var tools = ActivatorUtilities.CreateInstance<KeelJournalTools>(scope.ServiceProvider);
            var user = User(userId);

            var created = Json(await tools.UpsertTradeJournalAsync(user, tradeId, notes: "進場理由：突破", emotions: ["Calm"]));
            created.GetProperty("status").GetString().Should().Be("written");

            var preview = Json(await tools.UpsertTradeJournalAsync(user, tradeId, notes: "出場太早"));
            preview.GetProperty("status").GetString().Should().Be("needs_confirmation");
            (await NotesAsync(factory, userId, tradeId)).Should().Be("<p>進場理由：突破</p>", "預覽不得寫入");

            var token = preview.GetProperty("confirmToken").GetString();
            var written = Json(await tools.UpsertTradeJournalAsync(user, tradeId, notes: "出場太早", confirmToken: token));
            written.GetProperty("status").GetString().Should().Be("written");
            (await NotesAsync(factory, userId, tradeId)).Should().Be("<p>進場理由：突破</p><p>出場太早</p>");

            var read = Json(await tools.GetTradeJournalAsync(user, tradeId));
            read.GetProperty("notes").GetString().Should().Be("進場理由：突破\n\n出場太早");
        }
        finally
        {
            await DeleteUserAsync(factory, userId);
        }
    }

    /// <summary>
    /// 修改交易：改出場價沒給損益 → 確認後損益保留原值；要求重算 → 依 MNQ 規格（每點 2 美元、來回 1.34）重算。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task UpdateTrade_PreservesOrRecalculatesPnl()
    {
        using var factory = new DatabaseFactory();
        var (userId, tradeId) = await SeedAsync(factory);
        try
        {
            using var scope = factory.Services.CreateScope();
            var tools = ActivatorUtilities.CreateInstance<KeelJournalTools>(scope.ServiceProvider);
            var user = User(userId);

            var preview = Json(await tools.UpdateTradeAsync(user, tradeId, exit: 21020m));
            preview.GetProperty("status").GetString().Should().Be("needs_confirmation");
            preview.GetProperty("warnings").GetArrayLength().Should().Be(1);
            (await TradeAsync(factory, tradeId)).Exit.Should().Be(21010m, "預覽不得寫入");

            var kept = Json(await tools.UpdateTradeAsync(user, tradeId, exit: 21020m, confirmToken: preview.GetProperty("confirmToken").GetString()));
            kept.GetProperty("status").GetString().Should().Be("written");
            var afterKeep = await TradeAsync(factory, tradeId);
            afterKeep.Exit.Should().Be(21020m);
            afterKeep.Pnl.Should().Be(18.66m, "沒給損益也沒要求重算時保留原值");

            var recalcPreview = Json(await tools.UpdateTradeAsync(user, tradeId, recalculatePnl: true));
            var recalculated = Json(await tools.UpdateTradeAsync(user, tradeId, recalculatePnl: true,
                confirmToken: recalcPreview.GetProperty("confirmToken").GetString()));
            recalculated.GetProperty("status").GetString().Should().Be("written");
            var afterRecalc = await TradeAsync(factory, tradeId);
            afterRecalc.Pnl.Should().Be(20m * 2m - 1.34m, "20 點 × 每點 2 美元 − 來回 1.34");
            afterRecalc.PnlSource.Should().Be("calculated");
        }
        finally
        {
            await DeleteUserAsync(factory, userId);
        }
    }

    private static ClaimsPrincipal User(long userId)
        => new(new ClaimsIdentity([new Claim("sub", userId.ToString()), new Claim("demo", "false")], "test"));

    private static JsonElement Json(object value) => JsonSerializer.SerializeToElement(value);

    private static async Task<(long UserId, long TradeId)> SeedAsync(DatabaseFactory factory)
    {
        var suffix = Guid.NewGuid().ToString("N")[..8];
        await using var connection = await factory.Services.GetRequiredService<IDbConnectionFactory>().CreateOpenConnectionAsync();
        var userId = await connection.ExecuteScalarAsync<long>("""
            INSERT INTO users (email, password_hash, display_name, is_admin)
            VALUES (@Email, 'not-a-real-hash', 'MCP3 Test', false) RETURNING id;
            """, new { Email = $"mcp3-itest-{suffix}@example.invalid" });
        await connection.ExecuteAsync("INSERT INTO platforms (user_id, id, name) VALUES (@userId, @id, 'MCP3 Firm');",
            new { userId, id = $"m3p-{suffix}" });
        await connection.ExecuteAsync("""
            INSERT INTO accounts (user_id, id, platform_id, name, plan_size, stage, status, opened_on)
            VALUES (@userId, @id, @platformId, 'MCP3 Account', 50000, 'Funded', 'Active', DATE '2026-06-01');
            """, new { userId, id = $"m3a-{suffix}", platformId = $"m3p-{suffix}" });
        var tradeId = await connection.ExecuteScalarAsync<long>("""
            INSERT INTO trades (user_id, account_id, symbol, side, entry_price, exit_price, quantity, pnl, pnl_source, charges, traded_on, tags)
            VALUES (@userId, @accountId, 'MNQ', 'Long', 21000, 21010, 1, 18.66, 'calculated', 1.34, DATE '2026-12-22', '{}')
            RETURNING id;
            """, new { userId, accountId = $"m3a-{suffix}" });
        return (userId, tradeId);
    }

    private static async Task<string?> NotesAsync(DatabaseFactory factory, long userId, long tradeId)
    {
        await using var connection = await factory.Services.GetRequiredService<IDbConnectionFactory>().CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<string?>(
            "SELECT notes FROM trade_journals WHERE user_id = @userId AND trade_id = @tradeId;", new { userId, tradeId });
    }

    private static async Task<(decimal Exit, decimal Pnl, string PnlSource)> TradeAsync(DatabaseFactory factory, long tradeId)
    {
        await using var connection = await factory.Services.GetRequiredService<IDbConnectionFactory>().CreateOpenConnectionAsync();
        return await connection.QuerySingleAsync<(decimal, decimal, string)>(
            "SELECT exit_price, pnl, pnl_source FROM trades WHERE id = @tradeId;", new { tradeId });
    }

    private static async Task DeleteUserAsync(DatabaseFactory factory, long userId)
    {
        await using var connection = await factory.Services.GetRequiredService<IDbConnectionFactory>().CreateOpenConnectionAsync();
        await connection.ExecuteAsync("DELETE FROM users WHERE id = @userId;", new { userId });
    }

    /// <summary>
    /// 連到 TRADELOG_TEST_DB 的應用程式（只用來取得真實的 DI 服務）。
    /// </summary>
    private class DatabaseFactory : WebApplicationFactory<ReferenceProgram>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting(
                $"{DatabaseOptions.SectionName}:{nameof(DatabaseOptions.ConnectionString)}",
                Environment.GetEnvironmentVariable(RequiresTestDatabaseFactAttribute.ConnectionStringVariable));
        }
    }
}
