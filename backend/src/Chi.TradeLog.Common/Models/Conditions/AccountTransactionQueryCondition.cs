namespace Chi.TradeLog.Common.Models.Conditions;

/// <summary>
/// 資金帳本流水查詢條件（Condition）— Service 轉自 InfoModel，傳給 Repository 作為查詢條件。
/// </summary>
public class AccountTransactionQueryCondition
{
    /// <summary>
    /// 資料所屬使用者 ID（多租戶隔離範圍）。
    /// </summary>
    public long UserId { get; set; }

    /// <summary>
    /// 要查詢的帳戶 ID 清單；空清單代表不限帳戶（該使用者的全部流水）。
    /// </summary>
    public IReadOnlyList<string> AccountIds { get; set; } = [];
}
