namespace Chi.TradeLog.Common.Models.DataModels;

/// <summary>
/// 商品規格資料模型（DataModel）— 對應全域共用的 <c>instruments</c> 資料表（無 user_id）。
/// </summary>
public class InstrumentDataModel
{
    /// <summary>
    /// 商品代號（主鍵）。
    /// </summary>
    public string Symbol { get; set; } = string.Empty;

    /// <summary>
    /// 商品名稱。
    /// </summary>
    public string Name { get; set; } = string.Empty;

    /// <summary>
    /// 價格每移動 1.0 時每單位的價值。
    /// </summary>
    public decimal PointValue { get; set; }

    /// <summary>
    /// 最小跳動單位（tick size）。
    /// </summary>
    public decimal TickSize { get; set; }

    /// <summary>
    /// 每單位來回手續費預設值。
    /// </summary>
    public decimal RoundTripFee { get; set; }
}
