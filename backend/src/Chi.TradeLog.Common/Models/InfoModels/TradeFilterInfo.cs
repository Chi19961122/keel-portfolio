namespace Chi.TradeLog.Common.Models.InfoModels;

/// <summary>
/// 交易篩選條件（InfoModel），供 AI 工具查詢交易與計算統計共用。
/// </summary>
public class TradeFilterInfo
{
    /// <summary>
    /// 資料所屬使用者（由驗證後的身分填入，不接受外部指定）。
    /// </summary>
    public long UserId { get; set; }

    /// <summary>
    /// 起始交易日（含）；<c>null</c> 表示不限。
    /// </summary>
    public DateOnly? From { get; set; }

    /// <summary>
    /// 結束交易日（含）；<c>null</c> 表示不限。
    /// </summary>
    public DateOnly? To { get; set; }

    /// <summary>
    /// 限定的帳戶 ID；空清單表示使用者的全部帳戶。
    /// </summary>
    public IReadOnlyList<string> AccountIds { get; set; } = [];

    /// <summary>
    /// 商品代號（不分大小寫）；<c>null</c> 表示不限。
    /// </summary>
    public string? Symbol { get; set; }

    /// <summary>
    /// 方向 <c>Long</c>／<c>Short</c>；<c>null</c> 表示不限。
    /// </summary>
    public string? Side { get; set; }

    /// <summary>
    /// 必須包含的標籤（不分大小寫）；<c>null</c> 表示不限。
    /// </summary>
    public string? Tag { get; set; }
}
