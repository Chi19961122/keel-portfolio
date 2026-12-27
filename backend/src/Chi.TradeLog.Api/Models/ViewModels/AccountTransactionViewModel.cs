namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 資金帳本流水回應模型（ViewModel）。
/// <c>amount</c> 為**已帶符號**的金額（費用為負、payout 為正）——符號由後端依類型決定，
/// 前端直接顯示即可，不需再自行判斷正負。
/// </summary>
public class AccountTransactionViewModel
{
    /// <summary>
    /// 流水 ID（字串，與前端型別一致）。
    /// </summary>
    public string Id { get; init; } = string.Empty;

    /// <summary>
    /// 所屬帳戶 ID。
    /// </summary>
    public string AccountId { get; init; } = string.Empty;

    /// <summary>
    /// 流水類型（<c>eval_fee</c> / <c>activation_fee</c> / <c>reset_fee</c> /
    /// <c>subscription_fee</c> / <c>payout</c>）。
    /// </summary>
    public string Type { get; init; } = string.Empty;

    /// <summary>
    /// 已帶符號的金額（費用為負、payout 為正）。
    /// </summary>
    public decimal Amount { get; init; }

    /// <summary>
    /// 發生日期（ISO <c>yyyy-MM-dd</c>）。
    /// </summary>
    public DateOnly OccurredOn { get; init; }

    /// <summary>
    /// 備註（純文字；無備註時為 <c>null</c>）。
    /// </summary>
    public string? Note { get; init; }
}
