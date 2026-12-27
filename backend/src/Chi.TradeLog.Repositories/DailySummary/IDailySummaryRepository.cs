using Chi.TradeLog.Common.Models.DataModels;

namespace Chi.TradeLog.Repositories.DailySummary;

/// <summary>
/// 每日總結資料存取層（Repository）。所有操作皆以使用者為範圍（多租戶隔離）。
/// </summary>
public interface IDailySummaryRepository
{
    /// <summary>
    /// 取得指定使用者的全部每日總結（依日期由新到舊）。含 notes 供上層計算摘要。
    /// </summary>
    Task<IReadOnlyList<DailySummaryDataModel>> GetAllByUserAsync(
        long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 依使用者/日期取得單日總結；找不到時回傳 <c>null</c>。
    /// </summary>
    Task<DailySummaryDataModel?> GetAsync(
        long userId, DateOnly date, CancellationToken cancellationToken = default);

    /// <summary>
    /// 新增或更新單日總結（以 <c>(user_id, entry_date)</c> 為唯一鍵 upsert）。
    /// </summary>
    Task UpsertAsync(DailySummaryDataModel summary, CancellationToken cancellationToken = default);
}
