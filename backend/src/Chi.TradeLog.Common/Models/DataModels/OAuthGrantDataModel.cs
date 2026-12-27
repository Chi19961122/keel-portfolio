namespace Chi.TradeLog.Common.Models.DataModels;

/// <summary>
/// 使用者同意的 AI 客戶端連線（DataModel，對應 <c>oauth_grants</c>）。
/// </summary>
public class OAuthGrantDataModel
{
    /// <summary>
    /// 連線 ID。
    /// </summary>
    public long Id { get; set; }

    /// <summary>
    /// 使用者 ID。
    /// </summary>
    public long UserId { get; set; }

    /// <summary>
    /// 客戶端身分文件網址（client_id）。
    /// </summary>
    public string ClientId { get; set; } = string.Empty;

    /// <summary>
    /// 客戶端名稱（顯示用）。
    /// </summary>
    public string ClientName { get; set; } = string.Empty;

    /// <summary>
    /// 同意的權限範圍（空白分隔）。
    /// </summary>
    public string Scope { get; set; } = string.Empty;

    /// <summary>
    /// 建立時間。
    /// </summary>
    public DateTimeOffset CreatedAt { get; set; }

    /// <summary>
    /// 最後使用時間；NULL 表示尚未使用。
    /// </summary>
    public DateTimeOffset? LastUsedAt { get; set; }
}
