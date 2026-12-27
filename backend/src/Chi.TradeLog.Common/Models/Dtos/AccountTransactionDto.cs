namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 資金帳本流水資料傳輸物件（Dto）。金額為**已帶符號**的入庫值（費用為負、payout 為正）。
/// </summary>
public class AccountTransactionDto
{
    /// <summary>
    /// 流水主鍵。
    /// </summary>
    public long Id { get; set; }

    /// <summary>
    /// 所屬帳戶 id。
    /// </summary>
    public string AccountId { get; set; } = string.Empty;

    /// <summary>
    /// 流水類型。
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
    /// 備註（純文字）。
    /// </summary>
    public string? Note { get; set; }
}
