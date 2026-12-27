namespace Chi.TradeLog.Common.Models.DataModels;

/// <summary>
/// 交易筆記清單列（DataModel）— <c>trade_journals</c> join <c>trades</c>（兩邊皆以 user_id 為範圍），
/// 帳戶／商品／日期由交易導出。
/// </summary>
public class TradeJournalListItemDataModel
{
    /// <summary>
    /// 所屬交易 id。
    /// </summary>
    public long TradeId { get; set; }

    /// <summary>
    /// 交易所屬帳戶 id。
    /// </summary>
    public string AccountId { get; set; } = string.Empty;

    /// <summary>
    /// 交易商品代號。
    /// </summary>
    public string Symbol { get; set; } = string.Empty;

    /// <summary>
    /// 交易日期。
    /// </summary>
    public DateOnly TradedOn { get; set; }

    /// <summary>
    /// 筆記（HTML）。
    /// </summary>
    public string Notes { get; set; } = string.Empty;

    /// <summary>
    /// 情緒標籤。
    /// </summary>
    public string[] Emotions { get; set; } = [];

    /// <summary>
    /// 錯誤檢討清單的 JSON 字串（jsonb）。
    /// </summary>
    public string Mistakes { get; set; } = "[]";
}
