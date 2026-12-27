namespace Chi.TradeLog.Api.Models.Parameters;

/// <summary>
/// 編輯交易的請求參數（Parameter）。明確帶入的淨損益不再扣費。
/// </summary>
public class UpdateTradeParameter : TradeFieldsParameter
{
    /// <summary>
    /// 要把這筆交易搬去的帳戶 ID（**選填**）。
    /// <para>
    /// <c>null</c>／空字串／整個欄位不送 ＝ **沿用原帳戶**（舊客戶端的行為不變）；
    /// 帶入非空值則視為搬移，且只接受**本人名下**的帳戶——不是本人的帳戶與不存在的帳戶
    /// 一律回同一個 404，避免這個端點變成帳戶存在性的 oracle。
    /// </para>
    /// </summary>
    public string? AccountId { get; init; }

    /// <summary>
    /// 編輯時明確要求重新試算損益與費用。
    /// </summary>
    public bool RecalculatePnl { get; init; }

    /// <summary>
    /// 同時替換進出場時間，允許使用者清空時間。
    /// </summary>
    public bool ReplaceTimes { get; init; }
}
