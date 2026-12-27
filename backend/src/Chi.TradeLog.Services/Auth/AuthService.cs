using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Repositories.Users;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;

namespace Chi.TradeLog.Services.Auth;

/// <summary>
/// 認證 Service 實作。以 BCrypt 驗證密碼，成功後發行 JWT。
/// </summary>
public class AuthService : IAuthService
{
    /// <summary>
    /// 帳號不存在時用來「空跑」一次密碼驗證的假雜湊，避免登入回應時間洩漏 email 是否已註冊。
    /// <para>
    /// 刻意以 <c>HashPassword</c> 於型別初始化時產生（而非寫死常數）：BCrypt 的驗證耗時由
    /// 雜湊字串內嵌的 work factor 決定，走與真實密碼相同的產生路徑才能保證兩條路徑的
    /// work factor 一致；若日後調整 work factor，此處會自動跟著變。
    /// </para>
    /// <para>
    /// 內容為隨機字串，任何使用者輸入都不可能通過驗證（驗證結果一律捨棄，僅為耗時對齊）。
    /// </para>
    /// </summary>
    private static readonly string DummyPasswordHash =
        BCrypt.Net.BCrypt.HashPassword(Guid.NewGuid().ToString("N"));

    private readonly IUserRepository _userRepository;
    private readonly JwtOptions _jwtOptions;

    /// <summary>
    /// 建立認證 Service。
    /// </summary>
    public AuthService(IUserRepository userRepository, IOptions<JwtOptions> jwtOptions)
    {
        _userRepository = userRepository;
        _jwtOptions = jwtOptions.Value;
    }

    /// <summary>
    /// 驗證帳號密碼並發行 JWT；憑證錯誤時回傳 <c>null</c>。
    /// <para>
    /// <b>安全不變量</b>：帳號不存在與密碼錯誤兩條路徑都必須執行**恰好一次** BCrypt 驗證。
    /// 早期實作在帳號不存在時短路跳過驗證，使兩者回應時間差了一個 work factor 的量級
    /// （百毫秒對上近乎零），可被穩定量測而列舉出哪些 email 已註冊。修改本方法時，
    /// 不可為了「省掉沒必要的雜湊」而還原成短路寫法。
    /// </para>
    /// </summary>
    public async Task<AuthResultDto?> LoginAsync(
        string email, string password, bool remember = false, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByEmailAsync(email.Trim().ToLowerInvariant(), cancellationToken);

        // 兩條路徑都跑一次 Verify：帳號不存在時比對假雜湊，結果必然為 false 且一律捨棄，
        // 僅用於讓耗時與「帳號存在但密碼錯誤」對齊。
        var passwordMatches = BCrypt.Net.BCrypt.Verify(password, user?.PasswordHash ?? DummyPasswordHash);

        return user is not null && passwordMatches && CanIssue(user) ? BuildResult(user, remember) : null;
    }

    /// <summary>
    /// 為既有登入的使用者重新發行 JWT（延長工作階段）；使用者不存在時回傳 <c>null</c>。
    /// <paramref name="remember"/> 決定新權杖的效期（沿用原權杖的 <c>rem</c> claim）。
    /// </summary>
    public async Task<AuthResultDto?> RefreshAsync(
        string email, bool remember = false, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByEmailAsync(email.Trim().ToLowerInvariant(), cancellationToken);
        return user is not null && CanIssue(user) ? BuildResult(user, remember) : null;
    }

    private bool CanIssue(Common.Models.DataModels.UserDataModel user) =>
        _jwtOptions.DemoEmailOnly is null ||
        (user.IsDemo && !user.IsAdmin && user.Email == _jwtOptions.DemoEmailOnly);

    /// <summary>
    /// 由使用者資料組出登入結果（含新簽發的 JWT）。
    /// </summary>
    private AuthResultDto BuildResult(Common.Models.DataModels.UserDataModel user, bool remember) => new()
    {
        Token = CreateToken(
            user.Id, user.Email, user.DisplayName, user.IsAdmin, user.IsDemo, user.TokenVersion, remember && _jwtOptions.DemoEmailOnly is null),
        User = new UserDto { Name = user.DisplayName, Email = user.Email, IsAdmin = user.IsAdmin },
    };

    /// <summary>
    /// 依使用者資訊建立簽章後的 JWT。
    /// <paramref name="tokenVersion"/> 寫入 <c>ver</c> claim；簽發一律帶 DB 當前版本
    /// （bump 點須「先 bump 再簽發」，讓新權杖攜帶最新版本、舊權杖失效）。
    /// </summary>
    private string CreateToken(
        long userId, string email, string displayName, bool isAdmin, bool isDemo, int tokenVersion, bool remember)
    {
        var claims = new[]
        {
            new Claim(JwtRegisteredClaimNames.Sub, userId.ToString()),
            new Claim(JwtRegisteredClaimNames.Email, email),
            new Claim("name", displayName),
            new Claim("admin", isAdmin ? "true" : "false"),
            // demo：公開展示帳號旗標，供全域寫入封鎖 filter 判斷（唯讀展示模式）。
            // 走 claim 而非每請求查 DB，讓 filter 不依賴 OnTokenValidated 那次查詢的存在。
            // **若日後新增「切換 is_demo」的端點，該端點必須 bump token_version**，
            // 否則既有權杖會繼續帶著舊的 demo 值（見 ENGINEERING_SYSTEM 2.4）。
            new Claim("demo", isDemo ? "true" : "false"),
            new Claim("ver", tokenVersion.ToString()),
            // rem：登入時是否勾選「記住我」。換發（refresh、改密碼、改 email）時由 Controller 讀回，
            // 讓新權杖沿用同一種效期——否則第一次換發就會把 30 天的工作階段縮回 12 小時。
            new Claim("rem", remember ? "true" : "false"),
        };

        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_jwtOptions.Key));
        var credentials = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);

        var token = new JwtSecurityToken(
            issuer: _jwtOptions.Issuer,
            audience: _jwtOptions.Audience,
            claims: claims,
            expires: DateTime.UtcNow.AddMinutes(
                remember ? _jwtOptions.RememberExpiryMinutes : _jwtOptions.ExpiryMinutes),
            signingCredentials: credentials);

        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}
