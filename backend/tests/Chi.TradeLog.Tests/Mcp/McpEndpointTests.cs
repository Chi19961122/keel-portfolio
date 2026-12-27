using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Chi.TradeLog.Repositories.ApiTokens;
using Chi.TradeLog.Repositories.Instruments;
using Chi.TradeLog.Repositories.Settings;
using Chi.TradeLog.Services.ApiTokens;
using Chi.TradeLog.Tests.TestDoubles;
using FluentAssertions;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace Chi.TradeLog.Tests.Mcp;

/// <summary>
/// MCP 端點的端到端驗證：真正的驗證管線（JWT／金鑰分流與授權政策），只替換資料存取層。
/// </summary>
public class McpEndpointTests : IClassFixture<McpEndpointTests.McpApiFactory>
{
    private readonly McpApiFactory _factory;

    public McpEndpointTests(McpApiFactory factory)
    {
        _factory = factory;
    }

    /// <summary>
    /// 沒帶金鑰呼叫 MCP 一律 401。
    /// </summary>
    [Fact]
    public async Task Mcp_RequiresToken()
    {
        var response = await PostRpcAsync(null, "tools/list");

        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    /// <summary>
    /// 帶有效金鑰可列出第一階段的五個工具與第三階段的筆記、總結、修改工具。
    /// </summary>
    [Fact]
    public async Task Mcp_ListsAllTools()
    {
        var response = await PostRpcAsync(_factory.UserToken, "tools/list");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var result = await ReadResultAsync(response);
        result.GetProperty("tools").EnumerateArray().Select(tool => tool.GetProperty("name").GetString())
            .Should().BeEquivalentTo(
                "list_accounts", "list_instruments", "list_trades", "get_trade_stats", "create_trades",
                "get_trade_journal", "get_daily_summary", "upsert_trade_journal", "upsert_daily_summary", "update_trade");
    }

    /// <summary>
    /// 第三階段的寫入工具同樣擋示範帳號（在碰資料之前就擋下）。
    /// </summary>
    [Theory]
    [InlineData("upsert_trade_journal", """{"tradeId":1,"notes":"x"}""")]
    [InlineData("upsert_daily_summary", """{"date":"2026-12-22","notes":"x"}""")]
    [InlineData("update_trade", """{"tradeId":1,"qty":2}""")]
    public async Task PhaseThreeWriteTools_RejectDemoAccount(string tool, string arguments)
    {
        var response = await PostRpcAsync(_factory.DemoToken, "tools/call", new
        {
            name = tool,
            arguments = JsonDocument.Parse(arguments).RootElement,
        });

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var result = await ReadResultAsync(response);
        result.GetProperty("isError").GetBoolean().Should().BeTrue();
        result.GetProperty("content")[0].GetProperty("text").GetString().Should().Contain("示範帳號");
    }

    /// <summary>
    /// 金鑰只限 MCP：拿去呼叫 REST 端點（包含再建立金鑰）一律 403，外洩時不能用來改帳號或擴權。
    /// </summary>
    [Fact]
    public async Task Token_IsRejectedOnRestEndpoints()
    {
        var client = _factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", _factory.UserToken);

        (await client.GetAsync("/api/settings")).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        var create = await client.PostAsync("/api/settings/api-tokens",
            new StringContent("""{"name":"x"}""", Encoding.UTF8, "application/json"));
        create.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    /// <summary>
    /// 全域示範帳號過濾器不涵蓋 MCP，所以寫入工具要自己擋：示範帳號的金鑰呼叫 create_trades 必須回工具錯誤。
    /// </summary>
    [Fact]
    public async Task CreateTrades_IsRejected_ForDemoAccount()
    {
        var response = await PostRpcAsync(_factory.DemoToken, "tools/call", new
        {
            name = "create_trades",
            arguments = new
            {
                accountId = "a1",
                trades = new[] { new { symbol = "MNQ", side = "Long", entry = 1, exit = 2, qty = 1, date = "2026-12-22" } },
            },
        });

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var result = await ReadResultAsync(response);
        result.GetProperty("isError").GetBoolean().Should().BeTrue();
        result.GetProperty("content")[0].GetProperty("text").GetString().Should().Contain("示範帳號");
    }

    /// <summary>
    /// 未設定 OAuth:Issuer 時 OAuth 停用：授權伺服器中繼資料回 404，/mcp 的 401 不帶探索資訊。
    /// </summary>
    [Fact]
    public async Task OAuth_IsDisabled_WithoutIssuer()
    {
        var metadata = await _factory.CreateClient().GetAsync("/.well-known/oauth-authorization-server");
        var mcp = await PostRpcAsync(null, "tools/list");

        metadata.StatusCode.Should().Be(HttpStatusCode.NotFound);
        mcp.Headers.WwwAuthenticate.ToString().Should().NotContain("resource_metadata");
    }

    private async Task<HttpResponseMessage> PostRpcAsync(string? token, string method, object? parameters = null)
    {
        var client = _factory.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Post, "/mcp")
        {
            Content = new StringContent(
                JsonSerializer.Serialize(new { jsonrpc = "2.0", id = 1, method, @params = parameters ?? new { } }),
                Encoding.UTF8,
                "application/json"),
        };
        request.Headers.Accept.ParseAdd("application/json");
        request.Headers.Accept.ParseAdd("text/event-stream");
        request.Headers.Add("MCP-Protocol-Version", "2025-11-25");
        if (token is not null)
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }

        return await client.SendAsync(request);
    }

    private static async Task<JsonElement> ReadResultAsync(HttpResponseMessage response)
    {
        var body = await response.Content.ReadAsStringAsync();
        var json = body.Split('\n').FirstOrDefault(line => line.StartsWith("data: ", StringComparison.Ordinal))?[6..] ?? body;
        using var document = JsonDocument.Parse(json);
        return document.RootElement.GetProperty("result").Clone();
    }

    /// <summary>
    /// 以記憶體金鑰庫（一般使用者與示範帳號各一把）啟動的測試伺服器。
    /// </summary>
    public class McpApiFactory : WebApplicationFactory<ReferenceProgram>
    {
        /// <summary>
        /// 一般使用者（ID 1）的金鑰明文。
        /// </summary>
        public string UserToken { get; } = ApiTokenHelper.GenerateToken();

        /// <summary>
        /// 示範帳號（ID 3）的金鑰明文。
        /// </summary>
        public string DemoToken { get; } = ApiTokenHelper.GenerateToken();

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.ConfigureServices(services =>
            {
                var tokens = new FakeApiTokenRepository();
                tokens.Users[1] = ("user@keel.test", "User", false);
                tokens.Users[3] = ("member@keel.example", "Demo", true);
                tokens.InsertAsync(1, "user", ApiTokenHelper.Hash(UserToken), ApiTokenHelper.DisplayPrefix(UserToken)).GetAwaiter().GetResult();
                tokens.InsertAsync(3, "demo", ApiTokenHelper.Hash(DemoToken), ApiTokenHelper.DisplayPrefix(DemoToken)).GetAwaiter().GetResult();

                services.RemoveAll<IApiTokenRepository>();
                services.AddSingleton<IApiTokenRepository>(tokens);
                services.RemoveAll<ISettingsRepository>();
                services.AddScoped<ISettingsRepository, StubSettingsRepository>();
                services.RemoveAll<IInstrumentRepository>();
                services.AddScoped<IInstrumentRepository, StubInstrumentRepository>();
            });
        }
    }
}
