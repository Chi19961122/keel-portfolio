using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Chi.TradeLog.Tests.TestAuth;

/// <summary>
/// 測試用認證處理器：以請求標頭 <c>X-Test-User</c> 指定使用者 ID。
/// <para>
/// 供「per-user 配額是否真的依使用者分區」的測試使用——必須在**同一個**應用程式實例內
/// 切換身分才證明得了分區，換 factory 等於換一個全新的限流器，證明不了任何事。
/// </para>
/// </summary>
public class HeaderUserTestAuthHandler : AuthenticationHandler<AuthenticationSchemeOptions>
{
    /// <summary>
    /// 測試用認證方案名稱。
    /// </summary>
    public const string SchemeName = "HeaderUserTest";

    /// <summary>
    /// 指定使用者 ID 的請求標頭名稱。
    /// </summary>
    public const string UserHeader = "X-Test-User";

    /// <summary>
    /// 建立處理器。
    /// </summary>
    public HeaderUserTestAuthHandler(
        IOptionsMonitor<AuthenticationSchemeOptions> options,
        ILoggerFactory logger,
        UrlEncoder encoder)
        : base(options, logger, encoder)
    {
    }

    /// <summary>
    /// 以標頭指定的使用者 ID 認證通過；未帶標頭時視為未認證。
    /// </summary>
    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        if (Request.Headers.TryGetValue(UserHeader, out var userId) is false
            || string.IsNullOrWhiteSpace(userId))
        {
            return Task.FromResult(AuthenticateResult.NoResult());
        }

        var claims = new[]
        {
            new Claim(ClaimTypes.Name, $"User {userId}"),
            new Claim("sub", userId.ToString()),
        };
        var identity = new ClaimsIdentity(claims, SchemeName);
        var ticket = new AuthenticationTicket(new ClaimsPrincipal(identity), SchemeName);
        return Task.FromResult(AuthenticateResult.Success(ticket));
    }
}
