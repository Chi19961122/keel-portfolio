namespace Chi.TradeLog.Common.Enums;

/// <summary>
/// 平台／帳戶刪除的結果，供 Controller 對應 HTTP 狀態碼。
/// </summary>
public enum DeleteResult
{
    /// <summary>
    /// 刪除成功（204）。
    /// </summary>
    Deleted,

    /// <summary>
    /// 找不到資源，或該資源不屬於目前使用者（404）。
    /// </summary>
    NotFound,

    /// <summary>
    /// 遭拒：底下仍有資金帳本流水，不得靜默刪除金流（409）。
    /// </summary>
    HasTransactions,

    /// <summary>
    /// 遭拒：底下仍有交易紀錄（409）。
    /// <para>
    /// 與 <see cref="HasTransactions"/> 分成兩個值，是因為使用者要採取的補救動作不同
    /// （去刪資金流水 vs. 去刪交易），回應訊息必須講得出到底卡在哪一種資料。
    /// </para>
    /// </summary>
    HasTrades,
}
