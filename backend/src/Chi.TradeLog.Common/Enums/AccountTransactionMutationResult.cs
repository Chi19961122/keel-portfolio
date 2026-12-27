namespace Chi.TradeLog.Common.Enums;

/// <summary>
/// 資金帳本流水新增／更新的結果，供 Controller 對應 HTTP 狀態碼。
/// </summary>
public enum AccountTransactionMutationResult
{
    /// <summary>
    /// 操作成功。
    /// </summary>
    Ok,

    /// <summary>
    /// 找不到流水，或帳戶不存在／不屬於目前使用者。
    /// </summary>
    NotFound,

    /// <summary>
    /// 遭拒：該類型的流水不能記在此帳戶目前的階段上（見 <c>AccountStageTransactionRules</c>）。
    /// </summary>
    StageNotAllowed,
}
