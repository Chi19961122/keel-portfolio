using Chi.TradeLog.Common.Enums;

namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 更新交易的結果（比照 <see cref="DeleteTradeResult"/>）。
/// <para>
/// 逐筆交易筆記（計畫 S2）起不再帶 <c>JournalMoved</c>：筆記以 <c>trade_id</c> 綁定交易，
/// 編輯交易時筆記自動跟著交易，沒有「搬移」這件事。
/// </para>
/// </summary>
public class UpdateTradeResult
{
    /// <summary>
    /// 結果類別，供 Controller 對應 HTTP 狀態碼。
    /// </summary>
    public UpdateTradeOutcome Outcome { get; init; }

    /// <summary>
    /// 更新後的交易；<see cref="Outcome"/> 不是
    /// <see cref="UpdateTradeOutcome.Success"/> 時為 <c>null</c>。
    /// </summary>
    public TradeDto? Trade { get; init; }
}
