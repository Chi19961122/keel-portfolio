using Chi.TradeLog.Common.Models.Conditions;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.Trades;

namespace Chi.TradeLog.Tests.TestDoubles;

/// <summary>
/// 共用的 <see cref="ITradeRepository"/> 測試替身。
/// <para>
/// 目前只服務「刪除保護」這條路徑（<c>SettingsService</c> 刪帳戶／刪平台前查是否還有交易），
/// 其餘成員刻意**擲例外而非回空值**：若哪天有測試不小心走到那些成員，
/// 應該立刻爆掉，而不是拿到一個看起來正常的假答案。
/// </para>
/// </summary>
public class StubTradeRepository : ITradeRepository
{
    /// <summary>
    /// <see cref="ExistsForAccountAsync"/> 的回傳值（預設 false：帳戶底下沒有交易）。
    /// </summary>
    public bool AccountHasTrades { get; set; }

    /// <summary>
    /// <see cref="ExistsForPlatformAsync"/> 的回傳值（預設 false）。
    /// </summary>
    public bool PlatformHasTrades { get; set; }

    /// <summary>
    /// 最後一次查詢「帳戶是否有交易」時帶進來的 (userId, accountId)，供多租戶斷言使用。
    /// </summary>
    public (long UserId, string AccountId)? LastAccountProbe { get; private set; }

    /// <summary>
    /// 最後一次查詢「平台是否有交易」時帶進來的 (userId, platformId)。
    /// </summary>
    public (long UserId, string PlatformId)? LastPlatformProbe { get; private set; }

    /// <summary>
    /// 還原替身狀態。
    /// </summary>
    public void Reset()
    {
        AccountHasTrades = false;
        PlatformHasTrades = false;
        LastAccountProbe = null;
        LastPlatformProbe = null;
    }

    /// <summary>
    /// 判斷該使用者的該帳戶是否還有交易，並記錄查詢參數。
    /// </summary>
    public Task<bool> ExistsForAccountAsync(long userId, string accountId, CancellationToken cancellationToken = default)
    {
        LastAccountProbe = (userId, accountId);
        return Task.FromResult(AccountHasTrades);
    }

    /// <summary>
    /// 判斷該使用者的該平台底下是否還有交易，並記錄查詢參數。
    /// </summary>
    public Task<bool> ExistsForPlatformAsync(long userId, string platformId, CancellationToken cancellationToken = default)
    {
        LastPlatformProbe = (userId, platformId);
        return Task.FromResult(PlatformHasTrades);
    }

    /// <summary>
    /// 未支援（本替身只服務刪除保護路徑）。
    /// </summary>
    public Task<IReadOnlyList<TradeDataModel>> GetByAccountsAsync(
        TradeQueryCondition condition, CancellationToken cancellationToken = default)
        => throw new NotSupportedException(NotSupportedMessage);

    /// <summary>
    /// 未支援（本替身只服務刪除保護路徑）。
    /// </summary>
    public Task<long> InsertAsync(TradeDataModel trade, CancellationToken cancellationToken = default, Guid? requestId = null)
        => throw new NotSupportedException(NotSupportedMessage);

    /// <summary>
    /// 未支援（本替身只服務刪除保護路徑）。
    /// </summary>
    public Task<int> InsertManyAsync(IReadOnlyList<TradeDataModel> trades, CancellationToken cancellationToken = default, Guid? requestId = null)
        => throw new NotSupportedException(NotSupportedMessage);

    /// <summary>
    /// 未支援（本替身只服務刪除保護路徑）。
    /// </summary>
    public Task<int> UpdateAsync(TradeDataModel trade, CancellationToken cancellationToken = default)
        => throw new NotSupportedException(NotSupportedMessage);

    /// <summary>
    /// 未支援（本替身只服務刪除保護路徑）。
    /// </summary>
    public Task<TradeDataModel?> GetByIdAsync(long id, long userId, CancellationToken cancellationToken = default)
        => throw new NotSupportedException(NotSupportedMessage);

    /// <summary>
    /// 未支援（本替身只服務刪除保護路徑）。
    /// </summary>
    public Task<(decimal? AverageLoss, int LosingTradeCount)> GetAverageLossAsync(
        long userId, CancellationToken cancellationToken = default)
        => throw new NotSupportedException(NotSupportedMessage);

    /// <summary>
    /// 未支援（本替身只服務刪除保護路徑）。
    /// </summary>
    public Task<int> DeleteAsync(long id, long userId, CancellationToken cancellationToken = default)
        => throw new NotSupportedException(NotSupportedMessage);

    /// <summary>
    /// 未支援（本替身只服務刪除保護路徑）。
    /// </summary>
    public Task<(int TradesDeleted, bool HadTradeJournal, int FrozenCopiesDeleted)> DeleteWithJournalAsync(
        long id, long userId, CancellationToken cancellationToken = default)
        => throw new NotSupportedException(NotSupportedMessage);

    private const string NotSupportedMessage =
        "StubTradeRepository 只實作刪除保護用的 Exists 查詢；走到這裡代表測試接錯了替身。";
}
