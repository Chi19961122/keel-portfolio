namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 刪除交易的結果。
/// </summary>
public class DeleteTradeResult
{
    /// <summary>
    /// 是否真的刪到交易（<c>false</c> 代表找不到或不屬於該使用者）。
    /// </summary>
    public bool Deleted { get; init; }

    /// <summary>
    /// 是否連帶刪除了這筆交易的交易筆記。
    /// <para>
    /// 逐筆交易筆記（計畫 S2）起：等於「這筆交易刪除前，<c>trade_journals</c> 有沒有它的一列」——
    /// 在刪除的同一 transaction 內、DELETE 之前、帶 <c>user_id</c> 查得（該列隨後由外鍵 cascade 帶走）。
    /// **刻意不用凍結舊日記（<c>journal_entries</c>）的清除列數**：0029 之後新寫入的筆記沒有
    /// <c>source_journal_entry_id</c>，用那個計數會把「有筆記」誤報成 <c>false</c>。
    /// 前端需要這個值才能**照實**告訴使用者發生了什麼——沒有筆記時，
    /// 若顯示「筆記已一併刪除」就是在騙人。
    /// </para>
    /// </summary>
    public bool JournalDeleted { get; init; }
}
