namespace Chi.TradeLog.Common.Models.DataModels;

/// <summary>
/// 待處理密碼重設申請的讀取模型（DataModel）— <c>password_reset_tokens</c> join <c>users</c>。
/// 供 admin 管理介面列出「誰申請了重設但尚未產生連結」。
/// </summary>
public class PasswordResetRequestDataModel
{
    /// <summary>
    /// 申請的使用者 ID。
    /// </summary>
    public long UserId { get; set; }

    /// <summary>
    /// 使用者電子郵件。
    /// </summary>
    public string Email { get; set; } = string.Empty;

    /// <summary>
    /// 使用者顯示名稱。
    /// </summary>
    public string DisplayName { get; set; } = string.Empty;

    /// <summary>
    /// 申請時間。
    /// </summary>
    public DateTimeOffset RequestedAt { get; set; }
}
