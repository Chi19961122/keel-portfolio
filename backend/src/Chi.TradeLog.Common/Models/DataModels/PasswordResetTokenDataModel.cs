namespace Chi.TradeLog.Common.Models.DataModels;

/// <summary>
/// 密碼重設 token 資料模型（DataModel）— 對應 <c>password_reset_tokens</c> 資料表。
/// 狀態機：<c>TokenHash</c> 為 <c>null</c>＝待處理申請；填入 <c>TokenHash/IssuedAt/ExpiresAt</c>＝已發放；
/// <c>UsedAt</c> 非 <c>null</c>＝已使用（一次性）。DB 僅存 SHA-256 雜湊，明文不落庫。
/// </summary>
public class PasswordResetTokenDataModel
{
    /// <summary>
    /// 主鍵。
    /// </summary>
    public long Id { get; set; }

    /// <summary>
    /// 所屬使用者 ID（重設流程一律以此為準，不接受 client 指定）。
    /// </summary>
    public long UserId { get; set; }

    /// <summary>
    /// token 的 SHA-256（hex）；待處理申請時為 <c>null</c>。
    /// </summary>
    public string? TokenHash { get; set; }

    /// <summary>
    /// 使用者提出申請的時間。
    /// </summary>
    public DateTimeOffset RequestedAt { get; set; }

    /// <summary>
    /// admin 產生連結的時間；未發放前為 <c>null</c>。
    /// </summary>
    public DateTimeOffset? IssuedAt { get; set; }

    /// <summary>
    /// 連結到期時間（發放時 = 發放時間 + 24h）；未發放前為 <c>null</c>。
    /// </summary>
    public DateTimeOffset? ExpiresAt { get; set; }

    /// <summary>
    /// 重設成功的時間；未使用前為 <c>null</c>（一次性檢查依此欄位）。
    /// </summary>
    public DateTimeOffset? UsedAt { get; set; }
}
