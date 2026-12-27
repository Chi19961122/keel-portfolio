using Chi.TradeLog.Common.Models;

namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 交易筆記摘要回應模型（ViewModel）。供行為分析／feed 使用，不含 notes（HTML 可能很大）。
/// 帳戶／商品／日期由所屬交易導出。
/// </summary>
public class TradeJournalSummaryViewModel
{
    /// <summary>
    /// 所屬交易 id（字串，與 <see cref="TradeViewModel.Id"/> 一致）。
    /// </summary>
    public string TradeId { get; init; } = string.Empty;

    /// <summary>
    /// 交易所屬帳戶 id。
    /// </summary>
    public string AccountId { get; init; } = string.Empty;

    /// <summary>
    /// 交易商品代號。
    /// </summary>
    public string Symbol { get; init; } = string.Empty;

    /// <summary>
    /// 交易日期（ISO <c>yyyy-MM-dd</c>）。
    /// </summary>
    public DateOnly Date { get; init; }

    /// <summary>
    /// 筆記純文字摘要（≤140 字；無筆記時為 <c>null</c>）。
    /// </summary>
    public string? NoteSnippet { get; init; }

    /// <summary>
    /// 筆記全文是否超出摘要，供搜尋按需載入純文字。
    /// </summary>
    public bool NoteTruncated { get; init; }

    /// <summary>
    /// 筆記的內嵌截圖數，清單不傳送圖片本身。
    /// </summary>
    public int ScreenshotCount { get; init; }

    /// <summary>
    /// 情緒標籤。
    /// </summary>
    public IReadOnlyList<string> Emotions { get; init; } = [];

    /// <summary>
    /// 錯誤檢討清單。
    /// </summary>
    public IReadOnlyList<Mistake> Mistakes { get; init; } = [];
}
