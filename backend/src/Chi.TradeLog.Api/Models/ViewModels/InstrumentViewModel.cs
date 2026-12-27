namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 期貨商品規格回應模型（ViewModel）。
/// <c>pointValue</c> 語意為「價格每移動 1.0 的美元價值」，損益公式全商品一致：
/// <c>pnl = 價差 × pointValue × 口數</c>。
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
    /// 價格每移動 1.0 的美元價值。
    /// </summary>
    public decimal PointValue { get; init; }

    /// <summary>
    /// 最小跳動單位（tick size）。
    /// </summary>
    public decimal TickSize { get; init; }

    /// <summary>
    /// 每口來回手續費預設值（交易表單可覆寫）。
    /// </summary>
    public decimal RoundTripFee { get; init; }
}
