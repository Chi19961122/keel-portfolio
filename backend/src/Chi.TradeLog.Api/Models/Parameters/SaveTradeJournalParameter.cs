using Chi.TradeLog.Common.Models;

namespace Chi.TradeLog.Api.Models.Parameters;

/// <summary>
/// 儲存單筆交易筆記的請求參數（Parameter）。交易 id 取自路由，不在 body 內。
/// </summary>
public class SaveTradeJournalParameter
{
    /// <summary>
    /// 筆記（HTML）。
    /// </summary>
    public string Notes { get; init; } = string.Empty;

    /// <summary>
    /// 情緒標籤。
    /// </summary>
    public string[] Emotions { get; init; } = [];

    /// <summary>
    /// 錯誤檢討清單。
    /// </summary>
    public List<Mistake> Mistakes { get; init; } = [];
}
