namespace Chi.TradeLog.Common.Models.InfoModels;

/// <summary>
/// 儲存每日總結的資訊模型（InfoModel）。
/// </summary>
public class SaveDailySummaryInfo
{
    /// <summary>
    /// 發出請求的使用者 ID（由 Controller 依 JWT 填入）。
    /// </summary>
    public long UserId { get; set; }

    /// <summary>
    /// 總結日期（由 Controller 依路由 <c>{date}</c> 填入）。
    /// </summary>
    public DateOnly EntryDate { get; set; }

    /// <summary>
    /// 當日整體情緒（單選文字；可為 <c>null</c>）。
    /// </summary>
    public string? Mood { get; set; }

    /// <summary>
    /// 筆記（HTML；可為 <c>null</c>）。
    /// </summary>
    public string? Notes { get; set; }
}
