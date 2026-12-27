namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 商品規格回應模型（ViewModel）。
/// <c>pointValue</c> 語意為「價格每移動 1.0 時每單位的價值」，扣費前的估值公式為：
/// <c>價差 × pointValue × 數量</c>。
/// </summary>
public class InstrumentViewModel
{
    /// <summary>
    /// 商品代號。
    /// </summary>
    public string Symbol { get; init; } = string.Empty;

    /// <summary>
    /// 商品名稱。
    /// </summary>
    public string Name { get; init; } = string.Empty;

    /// <summary>
    /// 價格每移動 1.0 時每單位的價值。
    /// </summary>
    public decimal PointValue { get; init; }

    /// <summary>
    /// 最小跳動單位（tick size）。
    /// </summary>
    public decimal TickSize { get; init; }

    /// <summary>
    /// 每單位來回手續費預設值（交易表單可覆寫）。
    /// </summary>
    public decimal RoundTripFee { get; init; }
}
