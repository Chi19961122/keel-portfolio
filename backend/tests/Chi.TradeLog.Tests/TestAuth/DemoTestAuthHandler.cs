using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Chi.TradeLog.Tests.TestAuth;

/// <summary>
/// 測試用認證處理器：以**示範帳號**身分認證通過（帶 <c>demo=true</c> claim），
/// 供唯讀展示模式的整合測試使用。
/// </summary>
public class DemoTestAuthHandler : AuthenticationHandler<AuthenticationSchemeOptions>
{
    /// <summary>
    /// 測試用認證方案名稱。
    /// </summary>
    public const string SchemeName = "DemoTest";

    /// <summary>
    /// 建立示範帳號測試認證處理器。
    /// </summary>
    public DemoTestAuthHandler(
        IOptionsMonitor<AuthenticationSchemeOptions> options,
        ILoggerFactory logger,
        UrlEncoder encoder)
        : base(options, logger, encoder)
    {
    }

    /// <summary>
    /// 一律回傳帶 <c>demo=true</c> 的認證票證。
    /// </summary>
    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        var claims = new[]
        {
            new Claim(ClaimTypes.Name, "Demo User"),
            new Claim("sub", TestAuthHandler.TestUserId.ToString()),
            new Claim("email", "member@keel.example"),
            // 與正式 JWT 一致的 demo claim，DemoAccountWriteFilter 據此封鎖寫入。
            new Claim("demo", "true"),
        };
        var identity = new ClaimsIdentity(claims, SchemeName);
        var ticket = new AuthenticationTicket(new ClaimsPrincipal(identity), SchemeName);
        return Task.FromResult(AuthenticateResult.Success(ticket));
    }
}
