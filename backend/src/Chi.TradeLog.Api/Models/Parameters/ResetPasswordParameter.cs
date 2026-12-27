namespace Chi.TradeLog.Api.Models.Parameters;

/// <summary>
/// 以重設 token 設定新密碼的請求參數（Parameter）。
/// </summary>
public class ResetPasswordParameter
{
    /// <summary>
    /// admin 轉交的明文重設 token（由重設連結 URL 帶入）。
    /// </summary>
    public string Token { get; init; } = string.Empty;

    /// <summary>
    /// 新密碼。
    /// </summary>
    public string NewPassword { get; init; } = string.Empty;
}
