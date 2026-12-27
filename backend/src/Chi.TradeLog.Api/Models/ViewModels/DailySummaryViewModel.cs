namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 每日總結單日完整回應模型（ViewModel）— 含 notes。
/// </summary>
public class DailySummaryViewModel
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
    /// 筆記（HTML；可為 <c>null</c>）。
    /// </summary>
    public string? Notes { get; init; }
}
