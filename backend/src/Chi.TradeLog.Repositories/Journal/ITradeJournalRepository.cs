using Chi.TradeLog.Common.Models.Conditions;
using Chi.TradeLog.Common.Models.DataModels;

namespace Chi.TradeLog.Repositories.Journal;

/// <summary>
/// 逐筆交易筆記（<c>trade_journals</c>）資料存取層（Repository）。所有操作皆以使用者為範圍（多租戶隔離）。
/// </summary>
public interface ITradeJournalRepository
{
    /// <summary>
    /// 依交易 id ＋ 使用者 id 取得筆記；不存在或不屬於該使用者一律回傳 <c>null</c>（不區分兩者）。
    /// </summary>
    Task<TradeJournalDataModel?> GetAsync(TradeJournalCondition condition, CancellationToken cancellationToken = default);

    /// <summary>
    /// 新增或更新筆記；交易不存在或不屬於該使用者時不寫入任何列。回傳受影響列數（0＝未寫入）。
    /// </summary>
    Task<int> UpsertAsync(TradeJournalDataModel journal, CancellationToken cancellationToken = default);

    /// <summary>
    /// 取得指定使用者的全部交易筆記（含 notes；帳戶／商品／日期由交易導出），依交易日期由舊到新排序。
    /// </summary>
    Task<IReadOnlyList<TradeJournalListItemDataModel>> GetAllByUserAsync(
        long userId, CancellationToken cancellationToken = default);
}
