using System.Security.Claims;
using System.Text.Encodings.Web;
using Chi.TradeLog.Services.OAuth;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Options;

namespace Chi.TradeLog.Api.Authentication;

/// <summary>
/// MCP OAuth 存取通行證（<c>keel_oat_</c> 開頭）的驗證處理器。
/// 通行證只能用在 <c>/mcp</c>：身分帶 <c>token_type=oauth</c>，REST 端點的授權政策會拒絕。
/// </summary>
public class OAuthTokenAuthenticationHandler : AuthenticationHandler<AuthenticationSchemeOptions>
{
    /// <summary>
    /// 驗證方案名稱。
    /// </summary>
    public const string SchemeName = "OAuthToken";

    /// <summary>
    /// 身分種類 claim 的值（claim 名稱沿用 <see cref="ApiTokenAuthenticationHandler.TokenTypeClaim"/>）。
    /// </summary>
    public const string TokenTypeValue = "oauth";

    /// <summary>
    /// 授與權限範圍的 claim（空白分隔）。
    /// </summary>
    public const string ScopeClaim = "scope";

    private readonly IOAuthService _oauthService;

    /// <summary>
    /// 建立 OAuth 通行證驗證處理器。
    /// </summary>
    public OAuthTokenAuthenticationHandler(
        IOptionsMonitor<AuthenticationSchemeOptions> options,
        ILoggerFactory logger,
        UrlEncoder encoder,
        IOAuthService oauthService)
        : base(options, logger, encoder)
    {
        _oauthService = oauthService;
    }

    /// <summary>
    /// 驗證 Bearer 通行證；不是 OAuth 通行證格式時不處理（交給其他方案）。
    /// </summary>
    protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        var token = ApiTokenAuthenticationHandler.ReadBearer(Request);
        if (OAuthTokenHelper.LooksLike(token, OAuthTokenHelper.AccessTokenPrefix) is false)
        {
            return AuthenticateResult.NoResult();
        }

        var identity = await _oauthService.AuthenticateAsync(token!, Context.RequestAborted);
        if (identity is null)
        {
            return AuthenticateResult.Fail("通行證無效、已過期或連線已中斷。");
        }

        var claims = new[]
        {
            new Claim("sub", identity.UserId.ToString()),
            new Claim("email", identity.Email),
            new Claim("name", identity.DisplayName),
            new Claim("demo", identity.IsDemo ? "true" : "false"),
            new Claim(ApiTokenAuthenticationHandler.TokenTypeClaim, TokenTypeValue),
            new Claim("grant_id", identity.GrantId.ToString()),
            new Claim(ScopeClaim, identity.Scope),
        };
        var principal = new ClaimsPrincipal(new ClaimsIdentity(claims, SchemeName, "name", null));
        return AuthenticateResult.Success(new AuthenticationTicket(principal, SchemeName));
    }
}
