namespace Chi.TradeLog.Common.Models.DataModels;

/// <summary>
/// 每日總結資料模型（DataModel）— 對應 <c>daily_summaries</c> 資料表。
/// per-user per-date（不綁帳戶）。
/// </summary>
public class DailySummaryDataModel
{
    /// <summary>
    /// 資料所屬使用者 ID。
    /// </summary>
    public long UserId { get; set; }

    /// <summary>
    /// 總結日期（entry_date）。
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
