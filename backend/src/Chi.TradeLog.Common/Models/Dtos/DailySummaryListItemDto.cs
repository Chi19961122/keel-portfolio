namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 每日總結清單項目 Dto — 供 Journal feed 使用，
/// 不含整包 notes HTML，僅帶純文字摘要（<c>NoteSnippet</c>）。
/// </summary>
public class DailySummaryListItemDto
{
    /// <summary>
    /// 總結日期。
    /// </summary>
    public DateOnly EntryDate { get; set; }

    /// <summary>
    /// 當日整體情緒（單選文字；可為 <c>null</c>）。
    /// </summary>
    public string? Mood { get; set; }

    /// <summary>
    /// 筆記純文字摘要（≤140 字；無筆記時為 <c>null</c>）。
    /// </summary>
    public string? NoteSnippet { get; set; }

    /// <summary>
    /// 筆記全文是否超出摘要，供搜尋按需載入純文字。
    /// </summary>
    public bool NoteTruncated { get; set; }

    /// <summary>清單只取圖片張數，不帶圖片內容。</summary>
    public int ScreenshotCount { get; set; }
}
