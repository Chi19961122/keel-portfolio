using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using Chi.TradeLog.Repositories.OAuth;
using Chi.TradeLog.Services.OAuth;
using Chi.TradeLog.Tests.TestDoubles;
using FluentAssertions;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Xunit;

namespace Chi.TradeLog.Tests.Mcp;

/// <summary>
/// MCP OAuth 端到端（真正的路由、驗證分流與授權政策）：同意頁 API → /oauth/token → /mcp → 換新 → 中斷。
/// 只替換資料存取層、身分文件抓取器，以及「已登入的使用者」（帶測試標頭的請求才換成測試身分，其餘照正式分流）。
/// </summary>
public class OAuthFlowTests : IClassFixture<OAuthFlowTests.OAuthFlowApiFactory>
{
    private const string Issuer = "http://localhost";
    private const string Verifier = "dBjftJeZ4CVP-mJ92K1qqUweM2tbkO8zzNcgFQJB6c0";

    private readonly OAuthFlowApiFactory _factory;

    public OAuthFlowTests(OAuthFlowApiFactory factory)
    {
        _factory = factory;
    }

    /// <summary>
    /// 同意頁 API：登入後檢查請求，拿到應用程式名稱與回呼主機；沒登入 401。
    /// </summary>
    [Fact]
    public async Task Preview_RequiresLogin_AndDescribesClient()
    {
        var anonymous = await _factory.CreateClient().GetAsync("/api/oauth/authorize?" + AuthorizeQuery());
        var response = await LoggedIn(userId: 1).GetAsync("/api/oauth/authorize?" + AuthorizeQuery());

        anonymous.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        json.RootElement.GetProperty("isValid").GetBoolean().Should().BeTrue();
        json.RootElement.GetProperty("clientName").GetString().Should().Be("Claude");
        json.RootElement.GetProperty("redirectHost").GetString().Should().Be("claude.ai");
    }

    /// <summary>
    /// 完整流程：允許 → 換通行證（no-store）→ 用通行證呼叫 MCP → REST 拒絕通行證 → 換新 → 設定頁列出並中斷 → 通行證失效。
    /// </summary>
    [Fact]
    public async Task FullFlow_ThroughHttp()
    {
        var code = await ApproveAsync(userId: 11);

        var tokenResponse = await PostTokenAsync(new()
        {
            ["grant_type"] = "authorization_code",
            ["code"] = code,
            ["redirect_uri"] = FakeClientIdMetadataFetcher.ClaudeCallback,
            ["client_id"] = FakeClientIdMetadataFetcher.ClaudeClientId,
            ["code_verifier"] = Verifier,
            ["resource"] = Issuer + "/mcp",
        });
        tokenResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        tokenResponse.Headers.CacheControl!.NoStore.Should().BeTrue();
        using var tokens = JsonDocument.Parse(await tokenResponse.Content.ReadAsStringAsync());
        var accessToken = tokens.RootElement.GetProperty("access_token").GetString()!;
        var refreshToken = tokens.RootElement.GetProperty("refresh_token").GetString()!;
        tokens.RootElement.GetProperty("token_type").GetString().Should().Be("Bearer");
        tokens.RootElement.GetProperty("expires_in").GetInt32().Should().Be(3600);

        (await PostToolsListAsync(accessToken)).StatusCode.Should().Be(HttpStatusCode.OK);

        var rest = _factory.CreateClient();
        rest.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        (await rest.GetAsync("/api/settings")).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await rest.GetAsync("/api/settings/oauth-grants")).StatusCode.Should().Be(HttpStatusCode.Forbidden);

        var refreshResponse = await PostTokenAsync(new()
        {
            ["grant_type"] = "refresh_token",
            ["refresh_token"] = refreshToken,
            ["client_id"] = FakeClientIdMetadataFetcher.ClaudeClientId,
        });
        refreshResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        using var refreshed = JsonDocument.Parse(await refreshResponse.Content.ReadAsStringAsync());
        var newAccessToken = refreshed.RootElement.GetProperty("access_token").GetString()!;

        var owner = LoggedIn(userId: 11);
        var grants = await owner.GetFromJsonAsync<JsonElement>("/api/settings/oauth-grants");
        grants.GetArrayLength().Should().Be(1);
        grants[0].GetProperty("clientName").GetString().Should().Be("Claude");
        var grantId = grants[0].GetProperty("id").GetInt64();

        (await LoggedIn(userId: 12).DeleteAsync($"/api/settings/oauth-grants/{grantId}")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await owner.DeleteAsync($"/api/settings/oauth-grants/{grantId}")).StatusCode.Should().Be(HttpStatusCode.NoContent);

        (await PostToolsListAsync(newAccessToken)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    /// <summary>
    /// 換發失敗回 OAuth 格式（error、error_description），不是 ProblemDetails。
    /// </summary>
    [Fact]
    public async Task TokenEndpoint_Errors_UseOAuthFormat()
    {
        var response = await PostTokenAsync(new()
        {
            ["grant_type"] = "authorization_code",
            ["code"] = "keel_oac_doesnotexist0000000000000000",
            ["redirect_uri"] = FakeClientIdMetadataFetcher.ClaudeCallback,
            ["code_verifier"] = Verifier,
        });

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        json.RootElement.GetProperty("error").GetString().Should().Be("invalid_grant");
        json.RootElement.TryGetProperty("error_description", out _).Should().BeTrue();
    }

    /// <summary>
    /// 示範帳號按「允許」被擋（全域唯讀過濾器），不會發授權碼。
    /// </summary>
    [Fact]
    public async Task Approve_DemoAccount_IsForbidden()
    {
        var client = LoggedIn(userId: 3, demo: true);

        var response = await client.PostAsync("/api/oauth/authorize/approve", AuthorizeBody());

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    /// <summary>
    /// 只同意讀取的連線：可以查詢，但 create_trades 回工具錯誤。
    /// </summary>
    [Fact]
    public async Task ReadOnlyGrant_CannotCreateTrades()
    {
        var code = await ApproveAsync(userId: 21, scope: "keel:read");
        var tokenResponse = await PostTokenAsync(new()
        {
            ["grant_type"] = "authorization_code",
            ["code"] = code,
            ["redirect_uri"] = FakeClientIdMetadataFetcher.ClaudeCallback,
            ["client_id"] = FakeClientIdMetadataFetcher.ClaudeClientId,
            ["code_verifier"] = Verifier,
        });
        using var tokens = JsonDocument.Parse(await tokenResponse.Content.ReadAsStringAsync());
        var accessToken = tokens.RootElement.GetProperty("access_token").GetString()!;

        var response = await PostRpcAsync(accessToken, "tools/call", new
        {
            name = "create_trades",
            arguments = new
            {
                accountId = "a1",
                trades = new[] { new { symbol = "MNQ", side = "Long", entry = 1, exit = 2, qty = 1, date = "2026-12-22" } },
            },
        });

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var body = await response.Content.ReadAsStringAsync();
        var data = body.Split('\n').First(line => line.StartsWith("data: ", StringComparison.Ordinal))[6..];
        using var json = JsonDocument.Parse(data);
        var result = json.RootElement.GetProperty("result");
        result.GetProperty("isError").GetBoolean().Should().BeTrue();
        result.GetProperty("content")[0].GetProperty("text").GetString().Should().Contain("只同意讀取");
    }

    private async Task<string> ApproveAsync(long userId, string scope = "keel:read keel:write")
    {
        var response = await LoggedIn(userId).PostAsync("/api/oauth/authorize/approve", AuthorizeBody(scope));
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync());
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var redirect = new Uri(json.RootElement.GetProperty("redirectUrl").GetString()!);
        redirect.GetLeftPart(UriPartial.Path).Should().Be(FakeClientIdMetadataFetcher.ClaudeCallback);
        var query = redirect.Query.TrimStart('?').Split('&').Select(part => part.Split('=', 2))
            .ToDictionary(pair => pair[0], pair => Uri.UnescapeDataString(pair[1]));
        query["state"].Should().Be("s1");
        query["iss"].Should().Be(Issuer);
        return query["code"];
    }

    private static string AuthorizeQuery(string scope = "keel:read keel:write")
        => string.Join('&', AuthorizeFields(scope).Select(pair => $"{pair.Key}={Uri.EscapeDataString(pair.Value)}"));

    private static StringContent AuthorizeBody(string scope = "keel:read keel:write")
        => new(JsonSerializer.Serialize(AuthorizeFields(scope)), Encoding.UTF8, "application/json");

    private static Dictionary<string, string> AuthorizeFields(string scope) => new()
    {
        ["response_type"] = "code",
        ["client_id"] = FakeClientIdMetadataFetcher.ClaudeClientId,
        ["redirect_uri"] = FakeClientIdMetadataFetcher.ClaudeCallback,
        ["code_challenge"] = PkceHelper.ComputeChallenge(Verifier),
        ["code_challenge_method"] = "S256",
        ["scope"] = scope,
        ["resource"] = Issuer + "/mcp",
        ["state"] = "s1",
    };

    private HttpClient LoggedIn(long userId, bool demo = false)
    {
        var client = _factory.CreateClient();
        client.DefaultRequestHeaders.Add(TestLoginHandler.UserHeader, userId.ToString());
        if (demo)
        {
            client.DefaultRequestHeaders.Add(TestLoginHandler.DemoHeader, "true");
        }

        return client;
    }

    private Task<HttpResponseMessage> PostTokenAsync(Dictionary<string, string> form)
        => _factory.CreateClient().PostAsync("/oauth/token", new FormUrlEncodedContent(form));

    private Task<HttpResponseMessage> PostToolsListAsync(string token) => PostRpcAsync(token, "tools/list");

    private async Task<HttpResponseMessage> PostRpcAsync(string token, string method, object? parameters = null)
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
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await client.SendAsync(request);
    }

    /// <summary>
    /// 測試用登入身分：帶 <see cref="UserHeader"/> 的請求視為已登入（等同登入 JWT，沒有 token_type）。
    /// </summary>
    public class TestLoginHandler : AuthenticationHandler<AuthenticationSchemeOptions>
    {
        public const string SchemeName = "OAuthFlowTestLogin";
        public const string UserHeader = "X-Test-User";
        public const string DemoHeader = "X-Test-Demo";

        public TestLoginHandler(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder)
            : base(options, logger, encoder)
        {
        }

        protected override Task<AuthenticateResult> HandleAuthenticateAsync()
        {
            var userId = Request.Headers[UserHeader].ToString();
            var claims = new[]
            {
                new Claim("sub", userId),
                new Claim("name", $"User {userId}"),
                new Claim("demo", Request.Headers[DemoHeader] == "true" ? "true" : "false"),
            };
            var principal = new ClaimsPrincipal(new ClaimsIdentity(claims, SchemeName, "name", null));
            return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(principal, SchemeName)));
        }
    }

    /// <summary>
    /// 啟用 OAuth 的測試伺服器：記憶體 OAuth 資料層、假身分文件抓取器、帶測試標頭才走測試登入。
    /// </summary>
    public class OAuthFlowApiFactory : OAuthDiscoveryTests.OAuthMcpApiFactory
    {
        public FakeOAuthRepository OAuthRepository { get; } = new();

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            base.ConfigureWebHost(builder);
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<IOAuthRepository>();
                services.AddSingleton<IOAuthRepository>(OAuthRepository);
                services.RemoveAll<IClientIdMetadataFetcher>();
                services.AddSingleton<IClientIdMetadataFetcher, FakeClientIdMetadataFetcher>();

                services.AddAuthentication()
                    .AddScheme<AuthenticationSchemeOptions, TestLoginHandler>(TestLoginHandler.SchemeName, _ => { });
                services.PostConfigure<PolicySchemeOptions>("Keel", options =>
                {
                    var original = options.ForwardDefaultSelector!;
                    options.ForwardDefaultSelector = context => context.Request.Headers.ContainsKey(TestLoginHandler.UserHeader)
                        ? TestLoginHandler.SchemeName
                        : original(context);
                });
            });
        }
    }
}
