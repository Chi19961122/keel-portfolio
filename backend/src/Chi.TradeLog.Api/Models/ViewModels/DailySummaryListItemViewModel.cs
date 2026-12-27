namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 每日總結清單項目回應模型（ViewModel）— 供 Journal feed 使用，
/// 不含整包 notes HTML，僅帶純文字摘要（<c>NoteSnippet</c>）。
/// </summary>
public class DailySummaryListItemViewModel
{
    /// <summary>
    /// 總結日期（ISO <c>yyyy-MM-dd</c>）。
    /// </summary>
    public DateOnly EntryDate { get; init; }

    /// <summary>
    /// 當日整體情緒（單選文字；可為 <c>null</c>）。
    /// </summary>
    public string? Mood { get; init; }

    /// <summary>
    /// 筆記純文字摘要（≤140 字；無筆記時為 <c>null</c>）。
    /// </summary>
    public string? NoteSnippet { get; init; }

    /// <summary>
    /// 筆記全文是否超出摘要，供搜尋按需載入純文字。
    /// </summary>
    public bool NoteTruncated { get; init; }

    /// <summary>清單只取圖片張數，不帶圖片內容。</summary>
    public int ScreenshotCount { get; init; }
}
