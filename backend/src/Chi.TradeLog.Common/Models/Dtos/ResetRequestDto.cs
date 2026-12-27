namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 待處理密碼重設申請的資料傳輸物件（Dto）— 供 admin 列表使用。
/// </summary>
public class ResetRequestDto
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
