namespace Chi.TradeLog.Common.Models.InfoModels;

/// <summary>
/// AI 寫入逐筆交易筆記（InfoModel）。<c>null</c> 的欄位表示不變。
/// </summary>
public class AiTradeJournalChangeInfo
{
    /// <summary>
    /// 使用者 ID。
    /// </summary>
    public long UserId { get; set; }

    /// <summary>
    /// 交易 ID。
    /// </summary>
    public long TradeId { get; set; }

    /// <summary>
    /// 筆記純文字；<c>null</c> 表示不動筆記。
    /// </summary>
    public string? NotesText { get; set; }

    /// <summary>
    /// <c>true</c>＝取代整份筆記；<c>false</c>＝接在既有筆記後面。
    /// </summary>
    public bool ReplaceNotes { get; set; }

    /// <summary>
    /// 情緒標籤的完整清單；<c>null</c> 表示不變。
    /// </summary>
    public IReadOnlyList<string>? Emotions { get; set; }

    /// <summary>
    /// 這筆交易犯了的錯誤（勾選的項目完整清單）；<c>null</c> 表示不變。
    /// </summary>
    public IReadOnlyList<string>? MistakesMade { get; set; }

    /// <summary>
    /// 修改既有內容時，預覽回傳的確認碼。
    /// </summary>
    public string? ConfirmToken { get; set; }
}
