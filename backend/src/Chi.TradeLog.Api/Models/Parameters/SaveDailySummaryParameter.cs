namespace Chi.TradeLog.Api.Models.Parameters;

/// <summary>
/// 儲存每日總結的請求參數（Parameter）。日期來自路由 <c>{date}</c>，故此處僅含內容。
/// </summary>
public class SaveDailySummaryParameter
{
    /// <summary>
    /// 當日整體情緒（單選文字；可為 <c>null</c>）。
    /// </summary>
    public string? Mood { get; init; }

    /// <summary>
    /// 筆記（HTML；可為 <c>null</c>）。
    /// </summary>
    public string? Notes { get; init; }
}
