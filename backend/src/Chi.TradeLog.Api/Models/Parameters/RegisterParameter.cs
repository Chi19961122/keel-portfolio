namespace Chi.TradeLog.Api.Models.Parameters;

/// <summary>
/// 自助註冊請求參數（Parameter）。
/// </summary>
public class RegisterParameter
{
    /// <summary>
    /// 電子郵件（登入帳號）。
    /// </summary>
    public string Email { get; init; } = string.Empty;

    /// <summary>
    /// 密碼（由使用者自行提供，以 BCrypt 雜湊儲存）。
    /// </summary>
    public string Password { get; init; } = string.Empty;

    /// <summary>
    /// 顯示名稱。
    /// </summary>
    public string DisplayName { get; init; } = string.Empty;
}
