using Chi.TradeLog.Common.Models.Dtos;

namespace Chi.TradeLog.Services.Auth;

/// <summary>
/// 認證業務邏輯層（Service）。
/// </summary>
public interface IAuthService
{
    /// <summary>
    /// 驗證帳號密碼並發行 JWT；憑證錯誤時回傳 <c>null</c>。
    /// <paramref name="remember"/> 為 <c>true</c>（登入時勾選「記住我」）時簽發長效權杖。
    /// </summary>
    Task<AuthResultDto?> LoginAsync(
        string email, string password, bool remember = false, CancellationToken cancellationToken = default);

    /// <summary>
    /// 為既有登入的使用者重新發行 JWT（延長工作階段）；使用者不存在時回傳 <c>null</c>。
    /// <paramref name="remember"/> 決定新權杖的效期，呼叫端應沿用原權杖的 <c>rem</c> claim，
    /// 讓換發不會把「記住我」的工作階段縮短、也不會把一般工作階段拉長。
    /// </summary>
    Task<AuthResultDto?> RefreshAsync(
        string email, bool remember = false, CancellationToken cancellationToken = default);
}
