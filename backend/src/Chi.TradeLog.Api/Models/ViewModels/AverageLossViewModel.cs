namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 平均虧損回應（R 值的分母）。
/// </summary>
public class AverageLossViewModel
{
    /// <summary>
    /// 所有虧損交易的絕對值平均；**一筆虧損都沒有時為 <c>null</c>**（不是 0，也不省略欄位）。
    /// </summary>
    public decimal? AverageLoss { get; init; }

    /// <summary>
    /// 虧損交易筆數。為 0 時前端應顯示「—」而非計算 R。
    /// </summary>
    public int LosingTradeCount { get; init; }
}
