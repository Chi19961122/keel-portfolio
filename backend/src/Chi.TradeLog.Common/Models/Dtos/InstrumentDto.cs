namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 商品規格資料傳輸物件（Dto）。
/// </summary>
public class InstrumentDto
{
    /// <summary>
    /// 商品代號。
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
