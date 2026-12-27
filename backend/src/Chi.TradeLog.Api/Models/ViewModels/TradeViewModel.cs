namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 交易回應模型（ViewModel）。欄位對齊前端 <c>Trade</c> 型別（camelCase 序列化）。
/// </summary>
public class TradeViewModel
{
    /// <summary>
    /// 交易 ID（字串）。
    /// </summary>
    public string Id { get; init; } = string.Empty;

    /// <summary>
    /// 所屬帳戶 ID。
    /// </summary>
    public string AccountId { get; init; } = string.Empty;

    /// <summary>
    /// 商品代號。
    /// </summary>
    public string Sym { get; init; } = string.Empty;

    /// <summary>
    /// 方向：<c>Long</c> 或 <c>Short</c>。
    /// </summary>
    public string Side { get; init; } = string.Empty;

    /// <summary>
    /// 損益（美元）。
    /// </summary>
    public decimal Pnl { get; init; }

    /// <summary>
    /// 損益來源。calculated 依規格試算，provided 明確帶入，舊資料可為空值。
    /// </summary>
    public string? PnlSource { get; init; }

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
    /// 交易日期（ISO <c>yyyy-MM-dd</c>）。
    /// </summary>
    public DateOnly Date { get; init; }

    /// <summary>
    /// 標籤清單。
    /// </summary>
    public IReadOnlyList<string> Tags { get; init; } = [];

    /// <summary>
    /// 持倉分鐘數；缺進／出場時間戳時為 <c>null</c>。
    /// </summary>
    public int? HoldingMinutes { get; init; }

    /// <summary>
    /// 停損價（選填）。
    /// </summary>
    public decimal? StopLoss { get; init; }
    /// <summary>
    /// 選填的單行備註（純文字，**非 HTML**）。<c>null</c> 代表從未寫過。
    /// </summary>
    public string? Notes { get; init; }

    /// <summary>
    /// 手續費（無資料時為 <c>null</c>）。
    /// </summary>
    public decimal? Charges { get; init; }

    /// <summary>
    /// 進場時間（無資料時為 <c>null</c>）。
    /// </summary>
    public DateTimeOffset? OpenedAt { get; init; }

    /// <summary>
    /// 出場時間（無資料時為 <c>null</c>）。
    /// </summary>
    public DateTimeOffset? ClosedAt { get; init; }
}
