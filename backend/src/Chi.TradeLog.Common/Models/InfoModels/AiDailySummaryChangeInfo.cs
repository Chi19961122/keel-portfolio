namespace Chi.TradeLog.Common.Models.InfoModels;

/// <summary>
/// AI 寫入每日總結（InfoModel）。<c>null</c> 的欄位表示不變。
/// </summary>
public class AiDailySummaryChangeInfo
{
    /// <summary>
    /// 使用者 ID。
    /// </summary>
    public long UserId { get; set; }

    /// <summary>
    /// 總結日期。
    /// </summary>
    public DateOnly Date { get; set; }

    /// <summary>
    /// 總結純文字；<c>null</c> 表示不動。
    /// </summary>
    public string? NotesText { get; set; }

    /// <summary>
    /// <c>true</c>＝取代整份總結；<c>false</c>＝接在既有總結後面。
    /// </summary>
    public bool ReplaceNotes { get; set; }

    /// <summary>
    /// 當日情緒；<c>null</c> 表示不變，空字串表示清除。
    /// </summary>
    public string? Mood { get; set; }

    /// <summary>
    /// 修改既有內容時，預覽回傳的確認碼。
    /// </summary>
    public string? ConfirmToken { get; set; }
}
