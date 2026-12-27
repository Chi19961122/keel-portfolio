namespace Chi.TradeLog.Api.Models.Parameters;

/// <summary>
/// 資金帳本流水查詢的請求參數（Parameter）。
/// </summary>
public class TransactionQueryParameter
{
    /// <summary>
    /// 要查詢的帳戶 ID 清單（選填）；未帶時回傳該使用者的全部流水。
    /// </summary>
    public string[] AccountIds { get; init; } = [];
}
