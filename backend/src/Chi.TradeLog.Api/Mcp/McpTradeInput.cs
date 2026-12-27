using System.ComponentModel;

namespace Chi.TradeLog.Api.Mcp;

/// <summary>
/// MCP <c>create_trades</c> 工具的單筆交易輸入。欄位規則與網頁新增交易相同（見 <c>TradeFieldsValidator</c>）。
/// </summary>
public class McpTradeInput
{
    /// <summary>
    /// 商品代號。
    /// </summary>
    [Description("商品代號，例如 MNQ、MES、NQ、ES、YM、GC。合約月份代碼（如 MNQH7）會自動對應到商品規格。")]
    public string Symbol { get; init; } = string.Empty;

    /// <summary>
    /// 方向。
    /// </summary>
    [Description("方向：Long（做多）或 Short（做空）。")]
    public string Side { get; init; } = string.Empty;

    /// <summary>
    /// 進場價。
    /// </summary>
    [Description("進場均價，須大於 0。")]
    public decimal Entry { get; init; }

    /// <summary>
    /// 出場價。
    /// </summary>
    [Description("出場均價，須大於 0。")]
    public decimal Exit { get; init; }

    /// <summary>
    /// 口數。
    /// </summary>
    [Description("口數（數量），須大於 0。")]
    public int Qty { get; init; }

    /// <summary>
    /// 交易日。
    /// </summary>
    [Description("交易日，格式 YYYY-MM-DD。")]
    public DateOnly Date { get; init; }

    /// <summary>
    /// 進場時間。
    /// </summary>
    [Description("選填。進場時間，ISO 8601 並帶時區，例如 2026-12-24T22:31:00+08:00。")]
    public DateTimeOffset? OpenedAt { get; init; }

    /// <summary>
    /// 出場時間。
    /// </summary>
    [Description("選填。出場時間，ISO 8601 並帶時區；不可早於進場時間。")]
    public DateTimeOffset? ClosedAt { get; init; }

    /// <summary>
    /// 淨損益。
    /// </summary>
    [Description("選填。券商報表上的淨損益（已扣手續費，美元，虧損為負數）。有報表數字時一定要帶：有合約乘數時不能只用價差計算損益。不帶時依商品點值與手續費試算。")]
    public decimal? Pnl { get; init; }

    /// <summary>
    /// 手續費。
    /// </summary>
    [Description("選填。手續費（美元，不可為負）。不帶時依商品規格的來回手續費 × 口數估算。")]
    public decimal? Charges { get; init; }

    /// <summary>
    /// 標籤。
    /// </summary>
    [Description("選填。策略或情境標籤，例如 [\"突破\", \"開盤區間\"]。")]
    public string[]? Tags { get; init; }

    /// <summary>
    /// 備註。
    /// </summary>
    [Description("選填。單行純文字備註。")]
    public string? Notes { get; init; }

    /// <summary>
    /// 目的帳戶。
    /// </summary>
    [Description("選填。這筆要寫入的帳戶 ID；不帶時寫入工具參數 accountId 指定的帳戶。")]
    public string? AccountId { get; init; }
}
