namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 個人存取金鑰（Dto），不含明文與雜湊。
/// </summary>
public class ApiTokenDto
{
    /// <summary>
    /// 金鑰 ID。
    /// </summary>
    public long Id { get; set; }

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
