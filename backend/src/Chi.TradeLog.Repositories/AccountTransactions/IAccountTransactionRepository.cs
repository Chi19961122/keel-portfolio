using Chi.TradeLog.Common.Models.Conditions;
using Chi.TradeLog.Common.Models.DataModels;

namespace Chi.TradeLog.Repositories.AccountTransactions;

/// <summary>
/// 資金帳本流水資料存取層（Repository）。所有查詢與寫入皆以 user_id 為範圍（多租戶隔離）。
/// </summary>
public interface IAccountTransactionRepository
{
    /// <summary>
    /// 依使用者（可選帳戶清單）查詢流水，依發生日期由新到舊排序。
    /// </summary>
    Task<IReadOnlyList<AccountTransactionDataModel>> GetByConditionAsync(
        AccountTransactionQueryCondition condition,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// 依主鍵取得指定使用者的單筆流水；找不到（或不屬於該使用者）時回傳 <c>null</c>。
    /// </summary>
    Task<AccountTransactionDataModel?> GetByIdAsync(long id, long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 新增一筆流水（含 user_id），回傳新產生的主鍵。同一 requestId 重試時核對內容並回傳原主鍵。
    /// </summary>
    Task<long> InsertAsync(AccountTransactionDataModel transaction, CancellationToken cancellationToken = default, Guid? requestId = null);

    /// <summary>
    /// 更新指定流水（僅限資料所屬使用者），回傳受影響的列數。
    /// </summary>
    Task<int> UpdateAsync(AccountTransactionDataModel transaction, CancellationToken cancellationToken = default);

    /// <summary>
    /// 刪除指定使用者的指定流水，回傳受影響的列數。
    /// </summary>
    Task<int> DeleteAsync(long id, long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 判斷指定使用者的指定帳戶底下是否有流水（刪除保護用）。
    /// </summary>
    Task<bool> ExistsForAccountAsync(long userId, string accountId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 判斷指定使用者的指定平台底下（任一帳戶）是否有流水（刪除保護用）。
    /// </summary>
    Task<bool> ExistsForPlatformAsync(long userId, string platformId, CancellationToken cancellationToken = default);
}
