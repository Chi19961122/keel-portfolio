namespace Chi.TradeLog.Common.Models.DataModels;

/// <summary>
/// 資金帳本流水資料模型（DataModel）— 對應 <c>account_transactions</c> 資料表。
/// <see cref="Amount"/> 為**已帶符號**的入庫金額（費用為負、payout 為正），
/// 符號由 Service 依 <see cref="Type"/> 決定，Repository 只負責照存。
/// </summary>
public class AccountTransactionDataModel
{
    /// <summary>
    /// 流水主鍵（bigint identity）。
    /// </summary>
    public long Id { get; set; }

    /// <summary>
    /// 資料所屬使用者 ID。
    /// </summary>
    public long UserId { get; set; }

    /// <summary>
    /// 所屬帳戶 id。
    /// </summary>
    public string AccountId { get; set; } = string.Empty;

    /// <summary>
    /// 流水類型（見 <see cref="AccountTransactionTypes"/>）。
    /// </summary>
    public string Type { get; set; } = string.Empty;

    /// <summary>
    /// 已帶符號的金額（費用為負、payout 為正）。
    /// </summary>
    public decimal Amount { get; set; }

    /// <summary>
    /// 發生日期。
    /// </summary>
    public DateOnly OccurredOn { get; set; }

    /// <summary>
    /// 備註（純文字；無備註時為 <c>null</c>）。
    /// </summary>
    public string? Note { get; set; }
}
