using Chi.TradeLog.Common.Models.Conditions;
using Chi.TradeLog.Common.Models.DataModels;

namespace Chi.TradeLog.Repositories.Trades;

/// <summary>
/// 交易資料存取層（Repository）。所有操作皆以使用者為範圍（多租戶隔離）。
/// </summary>
public interface ITradeRepository
{
    /// <summary>
    /// 依使用者與帳戶查詢交易，依交易日期由新到舊排序。
    /// </summary>
    Task<IReadOnlyList<TradeDataModel>> GetByAccountsAsync(
        TradeQueryCondition condition,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// 新增一筆交易（含 user_id），回傳新產生的主鍵。同一 requestId 重試時核對內容並回傳原主鍵。
    /// </summary>
    Task<long> InsertAsync(TradeDataModel trade, CancellationToken cancellationToken = default, Guid? requestId = null);

    /// <summary>
    /// 於同一個 transaction 批次寫入交易與使用者標籤，回傳新增交易筆數。
    /// </summary>
    Task<int> InsertManyAsync(IReadOnlyList<TradeDataModel> trades, CancellationToken cancellationToken = default, Guid? requestId = null);

    /// <summary>
    /// 更新指定交易（僅限資料所屬使用者），回傳受影響的列數。
    /// 不碰任何筆記表：交易筆記以 <c>trade_id</c> 綁定，自動跟著交易。
    /// </summary>
    Task<int> UpdateAsync(TradeDataModel trade, CancellationToken cancellationToken = default);

    /// <summary>
    /// 依主鍵取得指定使用者的單筆交易；找不到時回傳 <c>null</c>。
    /// </summary>
    Task<TradeDataModel?> GetByIdAsync(long id, long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 刪除指定使用者的指定交易，回傳受影響的列數。
    /// </summary>
    /// <summary>
    /// 取得該使用者**全部歷史**交易的平均虧損與虧損筆數（R 值的分母）。
    /// 刻意不接受任何篩選條件——能被篩選就會被誤用。
    /// </summary>
    Task<(decimal? AverageLoss, int LosingTradeCount)> GetAverageLossAsync(
        long userId, CancellationToken cancellationToken = default);

    Task<int> DeleteAsync(long id, long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 刪除交易，並在同一 transaction 內、DELETE 之前：查得這筆交易有沒有交易筆記（<c>trade_journals</c>），
    /// 並依 <c>source_journal_entry_id</c> 清除它承接的凍結舊日記（<c>journal_entries</c>）；
    /// 該筆的 <c>trade_journals</c> 由外鍵 cascade 帶走。刪不到交易時整個 transaction Rollback。
    /// </summary>
    /// <returns>
    /// 受影響的交易列數、刪除前這筆交易是否有交易筆記（刪不到交易時為 <c>false</c>）、
    /// 以及被清除的凍結舊日記列數。
    /// </returns>
    Task<(int TradesDeleted, bool HadTradeJournal, int FrozenCopiesDeleted)> DeleteWithJournalAsync(
        long id, long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 判斷指定使用者的指定帳戶底下是否還有交易（刪除保護用）。
    /// </summary>
    Task<bool> ExistsForAccountAsync(long userId, string accountId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 判斷指定使用者的指定平台底下（任一帳戶）是否還有交易（刪除保護用）。
    /// </summary>
    Task<bool> ExistsForPlatformAsync(long userId, string platformId, CancellationToken cancellationToken = default);
}
