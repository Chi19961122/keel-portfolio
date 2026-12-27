using System.Net;
using System.Text.Json;
using Chi.TradeLog.Api.OAuth;
using Chi.TradeLog.Services.OAuth;
using FluentAssertions;
using Xunit;

namespace Chi.TradeLog.Tests.Mcp;

/// <summary>
/// MCP OAuth 的純函式規則：客戶端身分文件網址、回呼網址、身分文件內容、權限範圍、對象、PKCE 與公開位址。
/// </summary>
public class OAuthRulesTests
{
    private static readonly string[] Trusted = ["claude.ai"];

    /// <summary>
    /// 只接受信任網域上、https、預設埠、有路徑、無帳密與片段的 client_id。
    /// </summary>
    [Theory]
    [InlineData("https://claude.ai/oauth/claude-code-client-metadata", true)]
    [InlineData("https://CLAUDE.AI/oauth/metadata", true)]
    [InlineData("http://claude.ai/oauth/metadata", false)]
    [InlineData("https://claude.ai", false)]
    [InlineData("https://claude.ai/", false)]
    [InlineData("https://claude.ai:8443/oauth/metadata", false)]
    [InlineData("https://user:pass@claude.ai/oauth/metadata", false)]
    [InlineData("https://claude.ai/oauth/metadata#x", false)]
    [InlineData("https://evil.example/oauth/metadata", false)]
    [InlineData("https://claude.ai.evil.example/oauth/metadata", false)]
    [InlineData("https://sub.claude.ai/oauth/metadata", false)]
    [InlineData("https://104.18.0.1/oauth/metadata", false)]
    [InlineData("claude-code", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void TrustedClientId_Rules(string? clientId, bool expected)
    {
        OAuthClientRules.TryParseTrustedClientId(clientId, Trusted, out _).Should().Be(expected);
    }

    /// <summary>
    /// 回呼網址只接受 https 或本機迴路的 http，不得帶片段。
    /// </summary>
    [Theory]
    [InlineData("https://claude.ai/api/mcp/auth_callback", true)]
    [InlineData("http://localhost:3118/callback", true)]
    [InlineData("http://127.0.0.1:50000/callback", true)]
    [InlineData("http://[::1]:50000/callback", true)]
    [InlineData("http://claude.ai/api/mcp/auth_callback", false)]
    [InlineData("https://claude.ai/cb#frag", false)]
    [InlineData("javascript:alert(1)", false)]
    [InlineData("", false)]
    public void AcceptableRedirectUri_Rules(string redirectUri, bool expected)
    {
        OAuthClientRules.IsAcceptableRedirectUri(redirectUri).Should().Be(expected);
    }

    /// <summary>
    /// 回呼網址要完全相同；本機迴路例外，只忽略埠號（Claude Code 每次換埠），路徑仍須相同。
    /// </summary>
    [Theory]
    [InlineData("https://claude.ai/api/mcp/auth_callback", true)]
    [InlineData("https://claude.ai/api/mcp/auth_callback/", false)]
    [InlineData("https://claude.ai/api/mcp/auth_callback?x=1", false)]
    [InlineData("https://claude.ai:444/api/mcp/auth_callback", false)]
    [InlineData("http://localhost:3118/callback", true)]
    [InlineData("http://127.0.0.1:61234/callback", true)]
    [InlineData("http://localhost:3118/other", false)]
    [InlineData("http://127.0.0.1:61234/callback?evil=1", false)]
    public void RedirectUriMatches_Rules(string requested, bool expected)
    {
        string[] registered = ["https://claude.ai/api/mcp/auth_callback", "http://localhost/callback", "http://127.0.0.1/callback"];

        OAuthClientRules.RedirectUriMatches(requested, registered).Should().Be(expected);
    }

    /// <summary>
    /// 身分文件：client_id 必須與網址完全相同、要有名稱與可接受的回呼網址、只接受公開客戶端。
    /// </summary>
    [Fact]
    public void ParseMetadata_ValidatesDocument()
    {
        const string id = "https://claude.ai/oauth/meta";
        string Doc(object value) => JsonSerializer.Serialize(value);

        var ok = OAuthClientRules.ParseMetadata(
            Doc(new { client_id = id, client_name = "Claude", redirect_uris = new[] { "https://claude.ai/cb", "http://evil.example/cb" } }),
            id, out _);
        ok.Should().NotBeNull();
        ok!.ClientName.Should().Be("Claude");
        ok.RedirectUris.Should().Equal("https://claude.ai/cb");

        OAuthClientRules.ParseMetadata(Doc(new { client_id = id + "x", client_name = "C", redirect_uris = new[] { "https://a/cb" } }), id, out var p1)
            .Should().BeNull();
        p1.Should().Contain("client_id");
        OAuthClientRules.ParseMetadata(Doc(new { client_id = id, redirect_uris = new[] { "https://a/cb" } }), id, out _).Should().BeNull();
        OAuthClientRules.ParseMetadata(Doc(new { client_id = id, client_name = "C", redirect_uris = new[] { "http://evil/cb" } }), id, out _).Should().BeNull();
        OAuthClientRules.ParseMetadata(
            Doc(new { client_id = id, client_name = "C", redirect_uris = new[] { "https://a/cb" }, token_endpoint_auth_method = "private_key_jwt" }),
            id, out _).Should().BeNull();
        OAuthClientRules.ParseMetadata("not json", id, out _).Should().BeNull();
        OAuthClientRules.ParseMetadata("[]", id, out _).Should().BeNull();
    }

    /// <summary>
    /// 權限範圍：未帶給全部、忽略 offline_access、只要部分就只給部分、出現不支援的就拒絕。
    /// </summary>
    [Fact]
    public void NormalizeScopes_Rules()
    {
        OAuthClientRules.NormalizeScopes(null).Should().Equal("keel:read", "keel:write");
        OAuthClientRules.NormalizeScopes("keel:write keel:read offline_access").Should().Equal("keel:read", "keel:write");
        OAuthClientRules.NormalizeScopes("keel:read").Should().Equal("keel:read");
        OAuthClientRules.NormalizeScopes("keel:read admin").Should().BeNull();
    }

    /// <summary>
    /// 對象：scheme 與主機不分大小寫、忽略結尾斜線；其他網址、片段或查詢字串都不行。
    /// </summary>
    [Theory]
    [InlineData(null, true)]
    [InlineData("https://keel.example/mcp", true)]
    [InlineData("HTTPS://keel.example/mcp", true)]
    [InlineData("https://keel.example/mcp/", true)]
    [InlineData("https://keel.example", false)]
    [InlineData("https://keel.example/MCP", false)]
    [InlineData("https://evil.example/mcp", false)]
    [InlineData("https://keel.example/mcp#x", false)]
    [InlineData("https://keel.example/mcp?x=1", false)]
    public void ResourceMatches_Rules(string? requested, bool expected)
    {
        OAuthClientRules.ResourceMatches(requested, "https://keel.example/mcp").Should().Be(expected);
    }

    /// <summary>
    /// PKCE S256：對照另外以 Python 算出的向量；錯的 verifier、格式不合的值都不通過。
    /// </summary>
    [Fact]
    public void Pkce_VerifiesS256()
    {
        const string verifier = "dBjftJeZ4CVP-mJ92K1qqUweM2tbkO8zzNcgFQJB6c0";
        const string challenge = "VXNpJfYocBXFFT3cCCqF0BV-CEa4Tb-BxqLliRpF0eA";

        PkceHelper.ComputeChallenge(verifier).Should().Be(challenge);
        PkceHelper.Verify(verifier, challenge).Should().BeTrue();
        PkceHelper.Verify(verifier[..^1] + "x", challenge).Should().BeFalse();
        PkceHelper.Verify("too-short", challenge).Should().BeFalse();
        PkceHelper.Verify(verifier, verifier).Should().BeFalse();
        PkceHelper.IsValidChallenge(challenge).Should().BeTrue();
        PkceHelper.IsValidChallenge("plain-value").Should().BeFalse();
    }

    /// <summary>
    /// 抓身分文件時只連公開位址：迴路、私有、鏈路本機（含雲端中繼資料）、CGNAT、唯一本機位址都拒絕。
    /// </summary>
    [Theory]
    [InlineData("104.18.32.47", true)]
    [InlineData("2606:4700::6810:202f", true)]
    [InlineData("127.0.0.1", false)]
    [InlineData("10.1.2.3", false)]
    [InlineData("172.16.0.1", false)]
    [InlineData("192.168.1.1", false)]
    [InlineData("169.254.169.254", false)]
    [InlineData("100.64.0.1", false)]
    [InlineData("0.0.0.0", false)]
    [InlineData("224.0.0.1", false)]
    [InlineData("::1", false)]
    [InlineData("fd00::1", false)]
    [InlineData("fe80::1", false)]
    [InlineData("::ffff:10.0.0.1", false)]
    public void IsPublicAddress_Rules(string address, bool expected)
    {
        HttpClientIdMetadataFetcher.IsPublicAddress(IPAddress.Parse(address)).Should().Be(expected);
    }
}
