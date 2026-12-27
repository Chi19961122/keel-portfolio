namespace Chi.TradeLog.Api.Models.Parameters;

/// <summary>
/// 批次匯入交易的請求參數（Parameter）。
/// </summary>
public class ImportTradesParameter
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
    /// 要匯入的交易列。
    /// </summary>
    public List<ImportTradeRow> Trades { get; init; } = [];
}

/// <summary>
/// 匯入交易的單一列。損益可由券商報表明確帶入（期貨等有合約乘數的商品），
/// 未帶入時由後端以價差計算；R 值與持倉時間由後端推導。
/// </summary>
public class ImportTradeRow : TradeFieldsParameter
{
    /// <summary>
    /// 使用者確認的目的帳戶。省略時沿用整批指定的帳戶，來源識別碼不直接用於寫入。
    /// </summary>
    public string? DestinationAccountId { get; init; }

    /// <summary>
    /// CSV 中的既有損益來源，未指定時依淨額有無判斷。
    /// </summary>
    public string? PnlSource { get; init; }
}
