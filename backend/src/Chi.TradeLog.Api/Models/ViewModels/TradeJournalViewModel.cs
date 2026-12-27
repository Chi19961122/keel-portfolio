using Chi.TradeLog.Common.Models;

namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 單筆交易筆記回應模型（ViewModel）。
/// </summary>
public class TradeJournalViewModel
{
    /// <summary>
    /// 所屬交易 id（字串，與 <see cref="TradeViewModel.Id"/> 一致）。
    /// </summary>
    public string TradeId { get; init; } = string.Empty;

    /// <summary>
    /// 筆記（HTML）。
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
