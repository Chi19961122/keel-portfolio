namespace Chi.TradeLog.Api.Models.Parameters;

/// <summary>
/// 忘記密碼申請的請求參數（Parameter）。
/// </summary>
public class ForgotPasswordParameter
{
    /// <summary>
    /// 申請重設的電子郵件。
    /// </summary>
    public string Email { get; init; } = string.Empty;
}
