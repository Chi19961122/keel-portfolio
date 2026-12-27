namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 單筆交易筆記資料傳輸物件（Dto）。
/// </summary>
public class TradeJournalDto
{
    /// <summary>
    /// 所屬交易 id。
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
