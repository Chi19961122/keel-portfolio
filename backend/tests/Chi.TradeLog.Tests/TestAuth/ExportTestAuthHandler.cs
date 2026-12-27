using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Chi.TradeLog.Tests.TestAuth;

/// <summary>
/// 匯出測試專用的認證處理器，身分為**使用者 2**。
/// <para>
/// <b>刻意不用 <see cref="TestAuthHandler"/> 的預設使用者 1</b>：多租戶隔離測試若讓
/// 「登入者」與「資料擁有者」都是 1，那麼即使 Controller 把使用者寫死成 1 也會通過——
/// 測試會變成假綠。用 2 登入、同時在 1 之下也放資料，才真的證明資料是依 JWT 身分取出的。
/// </para>
/// </summary>
public class ExportTestAuthHandler : AuthenticationHandler<AuthenticationSchemeOptions>
{
    /// <summary>
    /// 測試用認證方案名稱。
    /// </summary>
    public const string SchemeName = "ExportTest";

    /// <summary>
    /// 登入者的使用者 ID（刻意不同於 <see cref="TestAuthHandler.TestUserId"/>）。
    /// </summary>
    public const long CurrentUserId = 2;

    /// <summary>
    /// 另一位使用者的 ID，其資料不得出現在匯出結果中。
    /// </summary>
    public const long OtherUserId = 1;

    /// <summary>
    /// 建立匯出測試認證處理器。
    /// </summary>
    public ExportTestAuthHandler(
        IOptionsMonitor<AuthenticationSchemeOptions> options,
        ILoggerFactory logger,
        UrlEncoder encoder)
        : base(options, logger, encoder)
    {
    }

    /// <summary>
    /// 一律以使用者 2 的身分認證通過。
    /// </summary>
    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        var claims = new[]
        {
            new Claim(ClaimTypes.Name, "Export User"),
            new Claim("sub", CurrentUserId.ToString()),
            new Claim("email", "user2@example.com"),
        };
        var identity = new ClaimsIdentity(claims, SchemeName);
        var ticket = new AuthenticationTicket(new ClaimsPrincipal(identity), SchemeName);
        return Task.FromResult(AuthenticateResult.Success(ticket));
    }
}
