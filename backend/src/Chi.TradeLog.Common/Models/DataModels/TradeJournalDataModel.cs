namespace Chi.TradeLog.Common.Models.DataModels;

/// <summary>
/// 交易筆記資料模型（DataModel）— 對應 <c>trade_journals</c> 資料表（一筆交易一篇）。
/// <c>Mistakes</c> 以 JSON 字串對應 jsonb 欄位。
/// </summary>
public class TradeJournalDataModel
{
    /// <summary>
    /// 所屬交易 id（主鍵）。
    /// </summary>
    public long TradeId { get; set; }

    /// <summary>
    /// 資料所屬使用者 ID。
    /// </summary>
    public long UserId { get; set; }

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
