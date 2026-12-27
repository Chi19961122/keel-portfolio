namespace Chi.TradeLog.Api.Models.Parameters;

/// <summary>
/// 登入請求參數（Parameter）。
/// </summary>
public class LoginParameter
{
    /// <summary>
    /// 電子郵件。
    /// </summary>
    public string Email { get; init; } = string.Empty;

    /// <summary>
    /// 密碼。
    /// </summary>
    public string Password { get; init; } = string.Empty;

    /// <summary>
    /// 是否「記住我」：<c>true</c> 簽發長效權杖（見 <c>JwtOptions.RememberExpiryMinutes</c>）。
    /// 選填，未帶視為 <c>false</c>（舊版前端行為不變）。
    /// </summary>
    public bool Remember { get; init; }
}
