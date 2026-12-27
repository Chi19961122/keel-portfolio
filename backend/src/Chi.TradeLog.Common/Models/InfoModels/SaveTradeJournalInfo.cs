namespace Chi.TradeLog.Common.Models.InfoModels;

/// <summary>
/// 儲存單筆交易筆記的資訊模型（InfoModel）。
/// </summary>
public class SaveTradeJournalInfo
{
    /// <summary>
    /// 發出請求的使用者 ID（由 Controller 依 JWT 填入）。
    /// </summary>
    public long UserId { get; set; }

    /// <summary>
    /// 交易 id（由 Controller 依路由填入）。
    /// </summary>
    public long TradeId { get; set; }

    /// <summary>
    /// 筆記（HTML）。
    /// </summary>
    public string Notes { get; set; } = string.Empty;

    /// <summary>
    /// 情緒標籤。
    /// </summary>
    public IReadOnlyList<string> Emotions { get; set; } = [];

    /// <summary>
    /// 錯誤檢討清單。
    /// </summary>
    public IReadOnlyList<Mistake> Mistakes { get; set; } = [];
}
