using Chi.TradeLog.Common.Models.Conditions;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.AccountTransactions;

namespace Chi.TradeLog.Tests.TestDoubles;

/// <summary>
/// 共用的 <see cref="IAccountTransactionRepository"/> 測試替身。
/// 以記憶體清單模擬資料表，並**比照 SQL 一律以 user_id 過濾**，
/// 讓跨租戶（IDOR）測試能真實反映「查不到別人的資料」。
/// </summary>
public class StubAccountTransactionRepository : IAccountTransactionRepository
{
    private long _nextId = 1;

    /// <summary>
    /// 最近一次新增的請求識別碼。
    /// </summary>
    public Guid? LastRequestId { get; private set; }

    /// <summary>
    /// 目前的流水資料（測試可直接預先塞入）。
    /// </summary>
    public List<AccountTransactionDataModel> Rows { get; } = [];

    /// <summary>
    /// 最後一次寫入（新增或更新）的流水，供測試檢查金額符號等欄位。
    /// </summary>
    public AccountTransactionDataModel? Saved { get; private set; }

    /// <summary>
    /// ExistsForAccountAsync 的固定回傳值；<c>null</c> 時依 <see cref="Rows"/> 判斷。
    /// </summary>
    public bool? AccountHasTransactions { get; set; }

    /// <summary>
    /// ExistsForPlatformAsync 的固定回傳值（預設 false）。
    /// </summary>
    public bool PlatformHasTransactions { get; set; }

    /// <summary>
    /// 依條件查詢（以 user_id 為範圍；有指定帳戶時再過濾帳戶）。
    /// </summary>
    public Task<IReadOnlyList<AccountTransactionDataModel>> GetByConditionAsync(
        AccountTransactionQueryCondition condition,
        CancellationToken cancellationToken = default)
    {
        IReadOnlyList<AccountTransactionDataModel> rows = Rows
            .Where(row => row.UserId == condition.UserId)
            .Where(row => condition.AccountIds.Count == 0 || condition.AccountIds.Contains(row.AccountId))
            .OrderByDescending(row => row.OccurredOn)
            .ThenByDescending(row => row.Id)
            .ToList();
        return Task.FromResult(rows);
    }

    /// <summary>
    /// 依主鍵與使用者取得單筆；不屬於該使用者時回 <c>null</c>（模擬 SQL 的 user_id 條件）。
    /// </summary>
    public Task<AccountTransactionDataModel?> GetByIdAsync(long id, long userId, CancellationToken cancellationToken = default)
        => Task.FromResult(Rows.FirstOrDefault(row => row.Id == id && row.UserId == userId));

    /// <summary>
    /// 新增並回傳新主鍵。
    /// </summary>
    public Task<long> InsertAsync(AccountTransactionDataModel transaction, CancellationToken cancellationToken = default, Guid? requestId = null)
    {
        LastRequestId = requestId;
        transaction.Id = _nextId++;
        Rows.Add(transaction);
        Saved = transaction;
        return Task.FromResult(transaction.Id);
    }

    /// <summary>
    /// 更新（僅限資料所屬使用者），回傳受影響列數。
    /// </summary>
    public Task<int> UpdateAsync(AccountTransactionDataModel transaction, CancellationToken cancellationToken = default)
    {
        var index = Rows.FindIndex(row => row.Id == transaction.Id && row.UserId == transaction.UserId);
        if (index < 0)
        {
            return Task.FromResult(0);
        }

        Rows[index] = transaction;
        Saved = transaction;
        return Task.FromResult(1);
    }

    /// <summary>
    /// 刪除（僅限資料所屬使用者），回傳受影響列數。
    /// </summary>
    public Task<int> DeleteAsync(long id, long userId, CancellationToken cancellationToken = default)
        => Task.FromResult(Rows.RemoveAll(row => row.Id == id && row.UserId == userId));

    /// <summary>
    /// 判斷該使用者的該帳戶是否有流水。
    /// </summary>
    public Task<bool> ExistsForAccountAsync(long userId, string accountId, CancellationToken cancellationToken = default)
        => Task.FromResult(AccountHasTransactions
            ?? Rows.Any(row => row.UserId == userId && row.AccountId == accountId));

    /// <summary>
    /// 依 <see cref="PlatformHasTransactions"/> 回傳。
    /// </summary>
    public Task<bool> ExistsForPlatformAsync(long userId, string platformId, CancellationToken cancellationToken = default)
        => Task.FromResult(PlatformHasTransactions);
}
