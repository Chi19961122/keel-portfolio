namespace Chi.TradeLog.Api.Models.Parameters;

/// <summary>
/// 編輯資金帳本流水的請求參數（Parameter）。流水 id 來自路由。
/// <para>
/// 所屬帳戶**不可透過編輯變更**（避免把既有金流改綁到其他帳戶），故無 accountId 欄位；
/// <see cref="Amount"/> 同樣一律填正數，符號由後端依 <see cref="Type"/> 決定。
/// </para>
/// </summary>
public class UpdateTransactionParameter
{
    /// <summary>
    /// 流水類型（<c>eval_fee</c> / <c>activation_fee</c> / <c>reset_fee</c> /
    /// <c>subscription_fee</c> / <c>payout</c>）。
    /// </summary>
    public string Type { get; init; } = string.Empty;

    /// <summary>
    /// 金額（正數）。
    /// </summary>
    public decimal Amount { get; init; }

    /// <summary>
    /// 發生日期。
    /// </summary>
    public DateOnly OccurredOn { get; init; }

    /// <summary>
    /// 備註（選填，純文字，長度上限 500）。
    /// </summary>
    public string? Note { get; init; }
}
