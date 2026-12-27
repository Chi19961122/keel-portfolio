namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 待處理密碼重設申請的回應模型（ViewModel）— 供 admin 列表使用。
/// </summary>
public class ResetRequestViewModel
{
    /// <summary>
    /// 申請的使用者 ID。
    /// </summary>
    public long UserId { get; init; }

    /// <summary>
    /// 使用者電子郵件。
    /// </summary>
    public string Email { get; init; } = string.Empty;

    /// <summary>
    /// 使用者顯示名稱。
    /// </summary>
    public string DisplayName { get; init; } = string.Empty;

    /// <summary>
    /// 申請時間。
    /// </summary>
    public DateTimeOffset RequestedAt { get; init; }
}
