using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;

namespace Chi.TradeLog.Services.DailySummary;

/// <summary>
/// 每日總結業務邏輯層（Service）。
/// </summary>
public interface IDailySummaryService
{
    /// <summary>
    /// 匯出本人的所有每日總結，包含完整 HTML 及無交易日。
    /// </summary>
    Task<IReadOnlyList<DailySummaryDto>> GetForExportAsync(
        long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 取得指定使用者的全部每日總結清單（輕量：僅日期、情緒與筆記純文字摘要）。
    /// </summary>
    Task<IReadOnlyList<DailySummaryListItemDto>> GetAllAsync(
        long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 依使用者/日期取得單日完整總結（含 notes）；找不到時回傳 <c>null</c>。
    /// </summary>
    Task<DailySummaryDto?> GetAsync(
        long userId, DateOnly date, CancellationToken cancellationToken = default);

    /// <summary>
    /// 儲存單日總結（新增或更新）。
    /// </summary>
    Task SaveAsync(SaveDailySummaryInfo info, CancellationToken cancellationToken = default);

    /// <summary>
    /// 取得登入者超過摘要長度的每日總結純文字，鍵為日期，包含沒有交易的日子。
    /// </summary>
    Task<IReadOnlyDictionary<string, string>> GetSearchTextAsync(
        long userId, CancellationToken cancellationToken = default);
}
