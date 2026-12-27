using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Hosting;
using Xunit;

namespace Chi.TradeLog.Tests.Mcp;

/// <summary>
/// MCP OAuth 第二階段 2a：探索。Claude 敲 /mcp 拿到 401 後，要能一路找到授權伺服器的登入與換發端點。
/// </summary>
public class OAuthDiscoveryTests : IClassFixture<OAuthDiscoveryTests.OAuthMcpApiFactory>
{
    private const string Issuer = "http://localhost";

    private readonly OAuthMcpApiFactory _factory;

    public OAuthDiscoveryTests(OAuthMcpApiFactory factory)
    {
        _factory = factory;
    }

    /// <summary>
    /// 沒帶通行證呼叫 /mcp：401，且 WWW-Authenticate 帶 resource_metadata（Claude 靠它找登入入口）。
    /// </summary>
    [Fact]
    public async Task Mcp_Unauthorized_PointsToResourceMetadata()
    {
        var response = await PostToolsListAsync(null);

        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        var challenge = response.Headers.WwwAuthenticate.ToString();
        challenge.Should().StartWith("Bearer");
        challenge.Should().Contain($"resource_metadata=\"{Issuer}/.well-known/oauth-protected-resource/mcp\"");
        challenge.Should().Contain("scope=\"keel:read keel:write\"");
    }

    /// <summary>
    /// Protected Resource Metadata：resource 必須與 MCP 網址完全相同，並指向 Keel 自己的授權伺服器。
    /// </summary>
    [Fact]
    public async Task ResourceMetadata_DescribesMcpResource()
    {
        var response = await _factory.CreateClient().GetAsync("/.well-known/oauth-protected-resource/mcp");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var root = json.RootElement;
        root.GetProperty("resource").GetString().Should().Be($"{Issuer}/mcp");
        root.GetProperty("authorization_servers").EnumerateArray().Select(item => item.GetString())
            .Should().Equal(Issuer);
        root.GetProperty("scopes_supported").EnumerateArray().Select(item => item.GetString())
            .Should().BeEquivalentTo("keel:read", "keel:write");
    }

    /// <summary>
    /// 授權伺服器中繼資料：Claude 要看到 S256、none 與 CIMD 才會用身分文件登記；issuer 要與網址一致。
    /// </summary>
    [Fact]
    public async Task AuthorizationServerMetadata_AdvertisesCimdAndPkce()
    {
        var response = await _factory.CreateClient().GetAsync("/.well-known/oauth-authorization-server");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var root = json.RootElement;
        root.GetProperty("issuer").GetString().Should().Be(Issuer);
        root.GetProperty("authorization_endpoint").GetString().Should().Be($"{Issuer}/oauth/authorize");
        root.GetProperty("token_endpoint").GetString().Should().Be($"{Issuer}/oauth/token");
        Strings(root, "code_challenge_methods_supported").Should().Equal("S256");
        Strings(root, "token_endpoint_auth_methods_supported").Should().Equal("none");
        Strings(root, "response_types_supported").Should().Equal("code");
        Strings(root, "grant_types_supported").Should().BeEquivalentTo("authorization_code", "refresh_token");
        root.GetProperty("client_id_metadata_document_supported").GetBoolean().Should().BeTrue();
        root.GetProperty("authorization_response_iss_parameter_supported").GetBoolean().Should().BeTrue();
        root.TryGetProperty("registration_endpoint", out _).Should().BeFalse("動態註冊（DCR）已棄用，不提供");
    }

    /// <summary>
    /// 啟用 OAuth 後，既有的個人存取金鑰照常可以呼叫 MCP（Claude Code 不受影響）。
    /// </summary>
    [Fact]
    public async Task Mcp_StillAcceptsPersonalAccessToken()
    {
        var response = await PostToolsListAsync(_factory.UserToken);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    /// <summary>
    /// 一般 REST 端點的 401 不受影響：不帶 MCP 的探索資訊（前端只看狀態碼登出）。
    /// </summary>
    [Fact]
    public async Task RestEndpoint_Unauthorized_HasNoResourceMetadata()
    {
        var response = await _factory.CreateClient().GetAsync("/api/settings");

        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        response.Headers.WwwAuthenticate.ToString().Should().NotContain("resource_metadata");
    }

    private static IEnumerable<string?> Strings(JsonElement root, string name)
        => root.GetProperty(name).EnumerateArray().Select(item => item.GetString());

    private async Task<HttpResponseMessage> PostToolsListAsync(string? token)
    {
        var client = _factory.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Post, "/mcp")
        {
            Content = new StringContent(
                """{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}""", Encoding.UTF8, "application/json"),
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

    /// <summary>
    /// 啟用 OAuth（issuer 為測試伺服器網址）的 MCP 測試伺服器。
    /// </summary>
    public class OAuthMcpApiFactory : McpEndpointTests.McpApiFactory
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            base.ConfigureWebHost(builder);
            builder.UseSetting("OAuth:Issuer", Issuer);
        }
    }
}
