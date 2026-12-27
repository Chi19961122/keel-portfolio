using System.Security.Claims;
using System.Text.Encodings.Web;
using Chi.TradeLog.Services.ApiTokens;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Options;

namespace Chi.TradeLog.Api.Authentication;

/// <summary>
/// 個人存取金鑰驗證處理器：讀取 <c>Authorization: Bearer keel_pat_…</c>，以雜湊比對 <c>api_tokens</c>。
/// 成功時簽出與 JWT 同名的 claim（<c>sub</c>／<c>email</c>／<c>name</c>／<c>demo</c>），
/// 另帶 <see cref="TokenTypeClaim"/>＝<see cref="TokenTypeValue"/>，授權政策據此把金鑰限制在 <c>/mcp</c>。
/// </summary>
public class ApiTokenAuthenticationHandler : AuthenticationHandler<AuthenticationSchemeOptions>
{
    /// <summary>
    /// 驗證方案名稱。
    /// </summary>
    public const string SchemeName = "ApiToken";

    /// <summary>
    /// 標記「這個身分來自個人存取金鑰」的 claim 名稱。
    /// </summary>
    public const string TokenTypeClaim = "token_type";

    /// <summary>
    /// <see cref="TokenTypeClaim"/> 的值。
    /// </summary>
    public const string TokenTypeValue = "api";

    private readonly IApiTokenService _apiTokenService;

    /// <summary>
    /// 建立個人存取金鑰驗證處理器。
    /// </summary>
    public ApiTokenAuthenticationHandler(
        IOptionsMonitor<AuthenticationSchemeOptions> options,
        ILoggerFactory logger,
        UrlEncoder encoder,
        IApiTokenService apiTokenService)
        : base(options, logger, encoder)
    {
        _apiTokenService = apiTokenService;
    }

    /// <summary>
    /// 從 Authorization 標頭取出 Bearer 值。
    /// </summary>
    public static string? ReadBearer(HttpRequest request)
    {
        var header = request.Headers.Authorization.ToString();
        const string prefix = "Bearer ";
        return header.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) ? header[prefix.Length..].Trim() : null;
    }

    /// <summary>
    /// 驗證金鑰；沒有帶金鑰時不參與（NoResult），金鑰無效時失敗。
    /// </summary>
    protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        var token = ReadBearer(Request);
        if (ApiTokenHelper.LooksLikeToken(token) is false)
        {
            return AuthenticateResult.NoResult();
        }

        var identity = await _apiTokenService.AuthenticateAsync(token!, Context.RequestAborted);
        if (identity is null)
        {
            return AuthenticateResult.Fail("金鑰無效或已撤銷。");
        }

        var claims = new[]
        {
            new Claim("sub", identity.UserId.ToString()),
            new Claim("email", identity.Email),
            new Claim("name", identity.DisplayName),
            new Claim("demo", identity.IsDemo ? "true" : "false"),
            new Claim(TokenTypeClaim, TokenTypeValue),
            new Claim("token_id", identity.TokenId.ToString()),
        };
        var principal = new ClaimsPrincipal(new ClaimsIdentity(claims, SchemeName, "name", null));
        return AuthenticateResult.Success(new AuthenticationTicket(principal, SchemeName));
    }
}
