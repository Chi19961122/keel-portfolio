using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Services.OAuth;
using Chi.TradeLog.Tests.TestDoubles;
using FluentAssertions;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Xunit;

namespace Chi.TradeLog.Tests.Mcp;

/// <summary>
/// MCP OAuth 授權伺服器的業務規則：同意、換發、輪替、重用偵測、過期、撤銷與示範帳號。
/// </summary>
public class OAuthServiceTests
{
    private const string Issuer = "https://keel.example";
    private const string Resource = Issuer + "/mcp";
    private const string Verifier = "dBjftJeZ4CVP-mJ92K1qqUweM2tbkO8zzNcgFQJB6c0";
    private const long UserId = 7;

    private readonly FakeOAuthRepository _repository = new();
    private readonly FakeClientIdMetadataFetcher _fetcher = new();
    private readonly StubTimeProvider _clock = new(new DateTimeOffset(2026, 12, 25, 12, 0, 0, TimeSpan.Zero));
    private readonly OAuthService _service;

    public OAuthServiceTests()
    {
        _service = new OAuthService(
            _repository,
            _fetcher,
            Options.Create(new OAuthOptions { Issuer = Issuer }),
            _clock,
            NullLogger<OAuthService>.Instance);
    }

    /// <summary>
    /// 有效請求：同意頁拿到 Claude 的名稱、回呼主機與兩種權限。
    /// </summary>
    [Fact]
    public async Task Preview_ValidRequest_DescribesClient()
    {
        var preview = await _service.PreviewAsync(Request());

        preview.IsValid.Should().BeTrue();
        preview.ClientName.Should().Be("Claude");
        preview.ClientHost.Should().Be("claude.ai");
        preview.RedirectHost.Should().Be("claude.ai");
        preview.IsLoopbackRedirect.Should().BeFalse();
        preview.Scopes.Should().Equal("keel:read", "keel:write");
    }

    /// <summary>
    /// 不信任的網域：連身分文件都不抓，錯誤只顯示在頁面上，絕不導回（防開放轉址）。
    /// </summary>
    [Fact]
    public async Task Preview_UntrustedClient_IsPageErrorWithoutFetching()
    {
        var preview = await _service.PreviewAsync(Request(r => r.ClientId = "https://evil.example/client.json"));

        preview.IsValid.Should().BeFalse();
        preview.Error.Should().Be("invalid_client");
        preview.ErrorRedirectUrl.Should().BeNull();
        _fetcher.FetchCount.Should().Be(0);
    }

    /// <summary>
    /// 回呼網址不在身分文件清單內、或身分文件抓不到：只顯示在頁面上。
    /// </summary>
    [Fact]
    public async Task Preview_UnregisteredRedirectOrMissingDocument_IsPageError()
    {
        var wrongRedirect = await _service.PreviewAsync(Request(r => r.RedirectUri = "https://claude.ai/other"));
        var missingDocument = await _service.PreviewAsync(Request(r => r.ClientId = "https://claude.ai/oauth/unknown"));

        wrongRedirect.Error.Should().Be("invalid_request");
        wrongRedirect.ErrorRedirectUrl.Should().BeNull();
        missingDocument.Error.Should().Be("invalid_client");
        missingDocument.ErrorRedirectUrl.Should().BeNull();
    }

    /// <summary>
    /// 回呼網址已驗證後的錯誤（缺 PKCE、不支援的範圍、對象不符）帶回客戶端，附 state 與 iss。
    /// </summary>
    [Theory]
    [InlineData("pkce", "invalid_request")]
    [InlineData("plain", "invalid_request")]
    [InlineData("scope", "invalid_scope")]
    [InlineData("resource", "invalid_target")]
    [InlineData("response_type", "unsupported_response_type")]
    public async Task Preview_RequestErrors_RedirectBackWithStateAndIss(string defect, string expectedError)
    {
        var preview = await _service.PreviewAsync(Request(r =>
        {
            switch (defect)
            {
                case "pkce": r.CodeChallenge = null; break;
                case "plain": r.CodeChallengeMethod = "plain"; break;
                case "scope": r.Scope = "keel:read admin"; break;
                case "resource": r.Resource = "https://evil.example/mcp"; break;
                case "response_type": r.ResponseType = "token"; break;
            }
        }));

        preview.IsValid.Should().BeFalse();
        preview.Error.Should().Be(expectedError);
        preview.ErrorRedirectUrl.Should().StartWith(FakeClientIdMetadataFetcher.ClaudeCallback + "?error=" + expectedError)
            .And.Contain("state=xyz")
            .And.Contain("iss=" + Uri.EscapeDataString(Issuer));
    }

    /// <summary>
    /// 示範帳號不能授權，也不會產生授權碼。
    /// </summary>
    [Fact]
    public async Task Approve_DemoAccount_IsRefused()
    {
        var result = await _service.ApproveAsync(UserId, isDemo: true, Request());

        result.IsDemoAccount.Should().BeTrue();
        result.Succeeded.Should().BeFalse();
        _repository.Codes.Should().BeEmpty();
    }

    /// <summary>
    /// 完整流程：同意 → 授權碼 → 換通行證 → 驗證存取通行證 → 換新（輪替）。
    /// </summary>
    [Fact]
    public async Task FullFlow_IssuesAndRotatesTokens()
    {
        var code = await ApproveAndGetCodeAsync();
        _repository.Codes.Values.Single().CodeHash.Should().NotBe(code, "授權碼明文不落庫");

        var tokens = await _service.ExchangeAsync(CodeExchange(code));
        tokens.Succeeded.Should().BeTrue(tokens.ErrorDescription);
        tokens.AccessToken.Should().StartWith("keel_oat_");
        tokens.RefreshToken.Should().StartWith("keel_ort_");
        tokens.ExpiresIn.Should().Be(3600);
        tokens.Scope.Should().Be("keel:read keel:write");
        _repository.Tokens.Keys.Should().NotContain(tokens.AccessToken!, "通行證明文不落庫");

        var identity = await _service.AuthenticateAsync(tokens.AccessToken!);
        identity.Should().NotBeNull();
        identity!.UserId.Should().Be(UserId);
        identity.Scope.Should().Be("keel:read keel:write");

        var refreshed = await _service.ExchangeAsync(new OAuthTokenRequestInfo
        {
            GrantType = "refresh_token",
            RefreshToken = tokens.RefreshToken,
            ClientId = FakeClientIdMetadataFetcher.ClaudeClientId,
            Resource = Resource,
        });
        refreshed.Succeeded.Should().BeTrue(refreshed.ErrorDescription);
        refreshed.RefreshToken.Should().NotBe(tokens.RefreshToken, "換發通行證必須輪替");
        (await _service.AuthenticateAsync(refreshed.AccessToken!)).Should().NotBeNull();
    }

    /// <summary>
    /// 本機迴路回呼（Claude Code）：不同埠號也接受，同意頁標示為本機。
    /// </summary>
    [Fact]
    public async Task Loopback_RedirectWithAnyPort_Works()
    {
        var request = Request(r => r.RedirectUri = "http://localhost:53682/callback");

        var preview = await _service.PreviewAsync(request);
        var code = await ApproveAndGetCodeAsync(request);
        var tokens = await _service.ExchangeAsync(CodeExchange(code, redirectUri: "http://localhost:53682/callback"));

        preview.IsLoopbackRedirect.Should().BeTrue();
        tokens.Succeeded.Should().BeTrue(tokens.ErrorDescription);
    }

    /// <summary>
    /// 授權碼只能用一次；第二次出現視為外洩，撤銷它換出的整個連線，已發的通行證跟著失效。
    /// </summary>
    [Fact]
    public async Task CodeReuse_RevokesGrant()
    {
        var code = await ApproveAndGetCodeAsync();
        var first = await _service.ExchangeAsync(CodeExchange(code));

        var second = await _service.ExchangeAsync(CodeExchange(code));

        second.Error.Should().Be("invalid_grant");
        (await _service.AuthenticateAsync(first.AccessToken!)).Should().BeNull();
    }

    /// <summary>
    /// 已輪替的換發通行證再次出現：視為外洩，整個連線撤銷，連新發的也失效。
    /// </summary>
    [Fact]
    public async Task RefreshReuse_RevokesGrant()
    {
        var tokens = await _service.ExchangeAsync(CodeExchange(await ApproveAndGetCodeAsync()));
        var refreshed = await _service.ExchangeAsync(Refresh(tokens.RefreshToken!));

        var replay = await _service.ExchangeAsync(Refresh(tokens.RefreshToken!));

        replay.Error.Should().Be("invalid_grant");
        (await _service.AuthenticateAsync(refreshed.AccessToken!)).Should().BeNull();
        (await _service.ExchangeAsync(Refresh(refreshed.RefreshToken!))).Error.Should().Be("invalid_grant");
    }

    /// <summary>
    /// 換發時的各種不符：PKCE 錯、回呼網址不同、client_id 不同、授權碼過期、對象不符。
    /// </summary>
    [Theory]
    [InlineData("verifier")]
    [InlineData("redirect")]
    [InlineData("client")]
    [InlineData("expired")]
    [InlineData("resource")]
    public async Task CodeExchange_Mismatches_AreRejected(string defect)
    {
        var code = await ApproveAndGetCodeAsync();
        var request = CodeExchange(code);
        switch (defect)
        {
            case "verifier": request.CodeVerifier = Verifier[..^1] + "Q"; break;
            case "redirect": request.RedirectUri = "http://localhost/callback"; break;
            case "client": request.ClientId = "https://claude.ai/oauth/other"; break;
            case "expired": _clock.Now = _clock.Now.AddSeconds(61); break;
            case "resource": request.Resource = "https://evil.example/mcp"; break;
        }

        var result = await _service.ExchangeAsync(request);

        result.Succeeded.Should().BeFalse();
        result.Error.Should().Be(defect == "resource" ? "invalid_target" : "invalid_grant");
    }

    /// <summary>
    /// 存取通行證 1 小時後失效；換發通行證 30 天內仍可換新。
    /// </summary>
    [Fact]
    public async Task AccessToken_ExpiresAfterOneHour_RefreshStillWorks()
    {
        var tokens = await _service.ExchangeAsync(CodeExchange(await ApproveAndGetCodeAsync()));

        _clock.Now = _clock.Now.AddMinutes(61);

        (await _service.AuthenticateAsync(tokens.AccessToken!)).Should().BeNull();
        (await _service.ExchangeAsync(Refresh(tokens.RefreshToken!))).Succeeded.Should().BeTrue();
    }

    /// <summary>
    /// 使用者中斷連線：存取與換發通行證都立即失效；別人的連線中斷不了。
    /// </summary>
    [Fact]
    public async Task RevokeGrant_InvalidatesTokens_AndIsOwnerOnly()
    {
        var tokens = await _service.ExchangeAsync(CodeExchange(await ApproveAndGetCodeAsync()));
        var grant = (await _service.ListGrantsAsync(UserId)).Single();
        grant.ClientName.Should().Be("Claude");
        grant.ClientHost.Should().Be("claude.ai");

        (await _service.RevokeGrantAsync(UserId + 1, grant.Id)).Should().BeFalse();
        (await _service.RevokeGrantAsync(UserId, grant.Id)).Should().BeTrue();

        (await _service.AuthenticateAsync(tokens.AccessToken!)).Should().BeNull();
        (await _service.ExchangeAsync(Refresh(tokens.RefreshToken!))).Error.Should().Be("invalid_grant");
        (await _service.ListGrantsAsync(UserId)).Should().BeEmpty();
    }

    /// <summary>
    /// 只同意讀取時，通行證的範圍就只有讀取。
    /// </summary>
    [Fact]
    public async Task ReadOnlyScope_IsCarriedIntoToken()
    {
        var code = await ApproveAndGetCodeAsync(Request(r => r.Scope = "keel:read"));
        var tokens = await _service.ExchangeAsync(CodeExchange(code));

        tokens.Scope.Should().Be("keel:read");
        (await _service.AuthenticateAsync(tokens.AccessToken!))!.Scope.Should().Be("keel:read");
    }

    /// <summary>
    /// 拒絕：導回客戶端並帶 access_denied、state 與 iss。
    /// </summary>
    [Fact]
    public async Task Deny_RedirectsWithAccessDenied()
    {
        var result = await _service.DenyAsync(Request());

        result.Succeeded.Should().BeTrue();
        result.RedirectUrl.Should().StartWith(FakeClientIdMetadataFetcher.ClaudeCallback + "?error=access_denied")
            .And.Contain("state=xyz").And.Contain("iss=");
    }

    /// <summary>
    /// 不支援的 grant_type 與缺參數回對應的 OAuth 錯誤碼。
    /// </summary>
    [Fact]
    public async Task TokenEndpoint_BadGrantTypes()
    {
        (await _service.ExchangeAsync(new OAuthTokenRequestInfo { GrantType = "client_credentials" })).Error
            .Should().Be("unsupported_grant_type");
        (await _service.ExchangeAsync(new OAuthTokenRequestInfo())).Error.Should().Be("invalid_request");
        (await _service.ExchangeAsync(new OAuthTokenRequestInfo { GrantType = "authorization_code" })).Error
            .Should().Be("invalid_request");
        (await _service.ExchangeAsync(new OAuthTokenRequestInfo { GrantType = "refresh_token", RefreshToken = "nope" })).Error
            .Should().Be("invalid_grant");
    }

    private async Task<string> ApproveAndGetCodeAsync(OAuthAuthorizationRequestInfo? request = null)
    {
        request ??= Request();
        var result = await _service.ApproveAsync(UserId, isDemo: false, request);
        result.Succeeded.Should().BeTrue(result.Preview?.ErrorDescription);
        var query = new Uri(result.RedirectUrl!).Query.TrimStart('?').Split('&')
            .Select(part => part.Split('=', 2))
            .ToDictionary(pair => pair[0], pair => Uri.UnescapeDataString(pair[1]));
        query["state"].Should().Be(request.State);
        query["iss"].Should().Be(Issuer);
        return query["code"];
    }

    private static OAuthAuthorizationRequestInfo Request(Action<OAuthAuthorizationRequestInfo>? change = null)
    {
        var request = new OAuthAuthorizationRequestInfo
        {
            ResponseType = "code",
            ClientId = FakeClientIdMetadataFetcher.ClaudeClientId,
            RedirectUri = FakeClientIdMetadataFetcher.ClaudeCallback,
            CodeChallenge = PkceHelper.ComputeChallenge(Verifier),
            CodeChallengeMethod = "S256",
            Scope = "keel:read keel:write",
            Resource = Resource,
            State = "xyz",
        };
        change?.Invoke(request);
        return request;
    }

    private static OAuthTokenRequestInfo CodeExchange(string code, string? redirectUri = null) => new()
    {
        GrantType = "authorization_code",
        Code = code,
        RedirectUri = redirectUri ?? FakeClientIdMetadataFetcher.ClaudeCallback,
        ClientId = FakeClientIdMetadataFetcher.ClaudeClientId,
        CodeVerifier = Verifier,
        Resource = Resource,
    };

    private static OAuthTokenRequestInfo Refresh(string refreshToken) => new()
    {
        GrantType = "refresh_token",
        RefreshToken = refreshToken,
        ClientId = FakeClientIdMetadataFetcher.ClaudeClientId,
        Resource = Resource,
    };
}
