namespace Chi.TradeLog.Api.Models.Parameters;

/// <summary>
/// 新增資金帳本流水的請求參數（Parameter）。
/// <para>
/// <see cref="Amount"/> 一律填**正數**；入庫的正負號由後端依 <see cref="Type"/> 決定
/// （payout 為正、費用為負），前端不需也不應自行帶符號。
/// </para>
/// </summary>
public class CreateTransactionParameter
{
    /// <summary>
    /// 同一次送出與重試沿用同一個非空 UUID。省略時每次請求分別入帳。
    /// </summary>
    public Guid? RequestId { get; init; }

    /// <summary>
    /// 寫入的帳戶 ID。
    /// </summary>
    public string AccountId { get; init; } = string.Empty;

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
