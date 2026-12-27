using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;

namespace Chi.TradeLog.Services.Journal;

/// <summary>
/// 逐筆交易筆記業務邏輯層（Service）。所有操作皆以使用者為範圍。
/// </summary>
public interface ITradeJournalService
{
    /// <summary>
    /// 取得指定交易的筆記；交易不存在、不屬於該使用者、或尚無筆記時一律回傳 <c>null</c>。
    /// </summary>
    Task<TradeJournalDto?> GetAsync(long userId, long tradeId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 儲存指定交易的筆記（新增或更新；notes 寫入前消毒）。交易不存在或不屬於該使用者時回傳 <c>false</c>。
    /// </summary>
    Task<bool> SaveAsync(SaveTradeJournalInfo info, CancellationToken cancellationToken = default);

    /// <summary>
    /// 取得指定使用者的全部交易筆記。<paramref name="includeNotes"/> 為 <c>false</c> 時 notes 回空字串，
    /// 僅帶純文字摘要；需要完整內容（如匯出）時帶 <c>true</c>。
    /// </summary>
    Task<IReadOnlyList<TradeJournalSummaryDto>> GetAllAsync(
        long userId, bool includeNotes = false, CancellationToken cancellationToken = default);

    /// <summary>
    /// 依目前登入者和所選帳戶取得長文，鍵為交易 ID。
    /// </summary>
    Task<IReadOnlyDictionary<string, string>> GetSearchTextAsync(
        TradeQueryInfo info, CancellationToken cancellationToken = default);
}
