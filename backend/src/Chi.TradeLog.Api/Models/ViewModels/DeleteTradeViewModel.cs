namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 刪除交易的回應。
/// </summary>
public class DeleteTradeViewModel
{
    /// <summary>
    /// 這筆交易的交易筆記是否被一併刪除。
    /// <para>
    /// 等於「這筆交易刪除前，<c>trade_journals</c> 有沒有它的一列」（同一 transaction、DELETE 之前查）。
    /// 前端據此決定要不要告訴使用者筆記也沒了；同日同商品其他交易的筆記不受影響、也不計入。
    /// </para>
    /// </summary>
    public bool JournalDeleted { get; init; }
}
