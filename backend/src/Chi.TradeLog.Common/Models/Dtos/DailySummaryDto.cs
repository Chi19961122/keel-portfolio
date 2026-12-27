namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 每日總結資料傳輸物件（Dto）— 單日完整內容（含 notes）。
/// </summary>
public class DailySummaryDto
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
    /// 筆記（HTML；可為 <c>null</c>）。
    /// </summary>
    public string? Notes { get; set; }
}
