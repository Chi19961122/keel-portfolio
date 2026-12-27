namespace Chi.TradeLog.Common.Models.DataModels;

/// <summary>
/// 個人存取金鑰資料模型（DataModel）— 對應 <c>api_tokens</c> 資料表（不含雜湊）。
/// </summary>
public class ApiTokenDataModel
{
    /// <summary>
    /// 主鍵。
    /// </summary>
    public long Id { get; set; }

    /// <summary>
    /// 所屬使用者 ID。
    /// </summary>
    public long UserId { get; set; }

    /// <summary>
    /// 使用者自訂名稱。
    /// </summary>
    public string Name { get; set; } = string.Empty;

    /// <summary>
    /// 金鑰開頭幾個字元（顯示用）。
    /// </summary>
    public string TokenPrefix { get; set; } = string.Empty;

    /// <summary>
    /// 建立時間。
    /// </summary>
    public DateTimeOffset CreatedAt { get; set; }

    /// <summary>
    /// 最後使用時間；從未使用為 <c>null</c>。
    /// </summary>
    public DateTimeOffset? LastUsedAt { get; set; }
}
