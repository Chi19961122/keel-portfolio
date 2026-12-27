namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 該使用者**全部歷史**交易的平均虧損，供前端計算 R 值的分母。
/// </summary>
public class AverageLossDto
{
    /// <summary>
    /// 所有虧損交易（<c>pnl &lt; 0</c>）的**絕對值平均**；一筆虧損都沒有時為 <c>null</c>。
    /// <para>
    /// <b>沒有虧損時刻意回 <c>null</c> 而不是 0 或 1</b>：0 會讓呼叫端除以零，
    /// 任何非零的替代值都是編造出來的分母（與已清除的 <c>SeededRand</c> 同一家族）。
    /// 用 <c>null</c> 讓「沒有依據」在型別上就看得見，呼叫端不可能不小心把它當數字用。
    /// </para>
    /// </summary>
    public decimal? AverageLoss { get; init; }

    /// <summary>
    /// 虧損交易筆數（<c>pnl &lt; 0</c>）。
    /// <para>
    /// 前端據此決定要顯示 R 還是「—」，**不必從 <c>AverageLoss</c> 是否為 <c>null</c> 反推**
    /// ——反推會在日後語意變動時悄悄失準。
    /// </para>
    /// </summary>
    public int LosingTradeCount { get; init; }
}
