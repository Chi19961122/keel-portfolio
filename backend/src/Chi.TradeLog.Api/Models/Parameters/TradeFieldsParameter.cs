namespace Chi.TradeLog.Api.Models.Parameters;

/// <summary>
/// 新增、編輯及匯入交易共用的交易欄位。帳戶歸屬與編輯選項由各端點處理。
/// </summary>
public abstract class TradeFieldsParameter
{
    /// <summary>
    /// 商品代號。
    /// </summary>
    public string Sym { get; init; } = string.Empty;

    /// <summary>
    /// 方向：<c>Long</c> 或 <c>Short</c>。
    /// </summary>
    public string Side { get; init; } = string.Empty;

    /// <summary>
    /// 進場價。
    /// </summary>
    public decimal Entry { get; init; }

    /// <summary>
    /// 出場價。
    /// </summary>
    public decimal Exit { get; init; }

    /// <summary>
    /// 數量。
    /// </summary>
    public int Qty { get; init; }

    /// <summary>
    /// 交易日期。
    /// </summary>
    public DateOnly Date { get; init; }

    /// <summary>
    /// 標籤清單。編輯時省略會保留原始標籤。
    /// </summary>
    public string[]? Tags { get; init; }

    /// <summary>
    /// 選填的單行備註（純文字，**非 HTML**；長度上限見 <c>TradeLimits.NotesMaxLength</c>）。
    /// <c>null</c> 代表從未寫過；送出空白字串等同清空（後端正規化為 <c>null</c>）。
    /// </summary>
    public string? Notes { get; init; }

    /// <summary>
    /// 明確帶入的淨損益（選填；期貨等有合約乘數的商品可覆寫自動計算值）。
    /// </summary>
    public decimal? Pnl { get; init; }

    /// <summary>
    /// 手續費（選填；商品對得到 instruments 規格時自動帶 口數×round_trip_fee，可覆寫）。
    /// </summary>
    public decimal? Charges { get; init; }

    /// <summary>
    /// 進場時間（含時區）。
    /// </summary>
    public DateTimeOffset? OpenedAt { get; init; }

    /// <summary>
    /// 出場時間（含時區）。
    /// </summary>
    public DateTimeOffset? ClosedAt { get; init; }
}
