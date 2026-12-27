namespace Chi.TradeLog.Api.Models.Parameters;

/// <summary>
/// 新增交易的請求參數（Parameter）。明確帶入的淨損益不再扣費。
/// </summary>
public class CreateTradeParameter : TradeFieldsParameter
{
    /// <summary>
    /// 同一次送出與重試沿用同一個非空 UUID。省略時每次請求分別入帳。
    /// </summary>
    public Guid? RequestId { get; init; }

    /// <summary>
    /// 寫入的帳戶 ID。
    /// </summary>
    public string AccountId { get; init; } = string.Empty;
}
