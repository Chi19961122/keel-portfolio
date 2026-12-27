namespace Chi.TradeLog.Common.Enums;

/// <summary>
/// 建立個人存取金鑰的結果類型。
/// </summary>
public enum CreateApiTokenOutcome
{
    /// <summary>
    /// 已建立。
    /// </summary>
    Created,

    /// <summary>
    /// 有效金鑰數量已達上限，需先撤銷舊金鑰。
    /// </summary>
    LimitReached,
}
