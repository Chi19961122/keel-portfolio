namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 交易筆記清單項目（Dto）。帳戶／商品／日期由所屬交易導出。
/// </summary>
public class TradeJournalSummaryDto
{
    /// <summary>
    /// 所屬交易 id。
    /// </summary>
    public long TradeId { get; set; }

    /// <summary>
    /// 交易所屬帳戶 id。
    /// </summary>
    public string AccountId { get; set; } = string.Empty;

    /// <summary>
    /// 交易商品代號。
    /// </summary>
    public string Symbol { get; set; } = string.Empty;

    /// <summary>
    /// 交易日期。
    /// </summary>
    public DateOnly Date { get; set; }

    /// <summary>
    /// 筆記（HTML）；清單預設不帶（空字串），僅匯出等需要完整內容的呼叫端才帶。
    /// </summary>
    public string Notes { get; set; } = string.Empty;

    /// <summary>
    /// 筆記純文字摘要（≤140 字；無筆記時為 <c>null</c>）。
    /// </summary>
    public string? NoteSnippet { get; set; }

    /// <summary>
    /// 筆記全文是否超出摘要，供搜尋按需載入純文字。
    /// </summary>
    public bool NoteTruncated { get; set; }

    /// <summary>
    /// 筆記的內嵌截圖數，清單不傳送圖片本身。
    /// </summary>
    public int ScreenshotCount { get; set; }

    /// <summary>
    /// 情緒標籤。
    /// </summary>
    public IReadOnlyList<string> Emotions { get; set; } = [];

    /// <summary>
    /// 錯誤檢討清單。
    /// </summary>
    public IReadOnlyList<Mistake> Mistakes { get; set; } = [];
}
