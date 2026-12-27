using Chi.TradeLog.Common.Models;

namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 全資料匯出裡的單筆交易筆記（<c>GET /api/export</c> 的 <c>journals[]</c>）。
/// <para>
/// 逐筆交易筆記（Migration 0029，計畫 S2）起只來自 <c>trade_journals</c>，一筆交易至多一篇；
/// 以 <see cref="TradeId"/> 對回 <c>trades[]</c> 的 <c>id</c>。帳戶／商品／日期由所屬交易導出
/// （保留這三欄是為了讓舊的匯出檔消費端仍讀得到熟悉的欄位）。
/// </para>
/// <para>
/// <b>刻意另立型別</b>：S1–S2 期間舊端點 <c>GET /api/journal</c>（商品×日）仍在服役，其回應型別
/// <c>JournalViewModel</c> 不能為匯出加 <c>tradeId</c>；該端點與型別已於 S3 移除。
/// </para>
/// </summary>
public class TradeJournalExportViewModel
{
    /// <summary>
    /// 所屬交易 id（字串，與 <see cref="TradeViewModel.Id"/> 一致）。
    /// </summary>
    public string TradeId { get; init; } = string.Empty;

    /// <summary>
    /// 交易所屬帳戶 id（由交易導出）。
    /// </summary>
    public string AccountId { get; init; } = string.Empty;

    /// <summary>
    /// 交易商品代號（由交易導出）。
    /// </summary>
    public string Symbol { get; init; } = string.Empty;

    /// <summary>
    /// 交易日期（ISO <c>yyyy-MM-dd</c>，由交易導出）。
    /// </summary>
    public DateOnly Date { get; init; }

    /// <summary>
    /// 筆記（完整 HTML，含內嵌截圖；不是摘要）。
    /// </summary>
    public string Notes { get; init; } = string.Empty;

    /// <summary>
    /// 情緒標籤。
    /// </summary>
    public IReadOnlyList<string> Emotions { get; init; } = [];

    /// <summary>
    /// 錯誤檢討清單。
    /// </summary>
    public IReadOnlyList<Mistake> Mistakes { get; init; } = [];
}
