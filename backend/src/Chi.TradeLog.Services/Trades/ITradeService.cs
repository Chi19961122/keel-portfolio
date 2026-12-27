using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;

namespace Chi.TradeLog.Services.Trades;

/// <summary>
/// 交易業務邏輯層（Service）。所有操作皆以使用者為範圍（多租戶隔離）。
/// </summary>
public interface ITradeService
{
    /// <summary>
    /// 依查詢資訊取得交易（以使用者為範圍）。
    /// </summary>
    Task<IReadOnlyList<TradeDto>> GetTradesAsync(
        TradeQueryInfo info,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// 新增一筆交易（損益、R 值、持倉時間由後端計算）；帳戶不屬於使用者時回傳 <c>null</c>。
    /// </summary>
    Task<TradeDto?> CreateTradeAsync(
        SaveTradeInfo info,
        CancellationToken cancellationToken = default,
        Guid? requestId = null);

    /// <summary>
    /// 批次匯入交易，逐列可指定本人其他目的帳戶。任一帳戶不屬於使用者時回傳 <c>null</c>，
    /// 否則回傳新增筆數與「代號對不到規格」的統計。
    /// </summary>
    Task<ImportTradesResult?> ImportTradesAsync(
        long userId,
        string accountId,
        IReadOnlyList<SaveTradeInfo> infos,
        CancellationToken cancellationToken = default,
        Guid? requestId = null);

    /// <summary>
    /// 取得使用者的一筆交易；不存在或不屬於該使用者時回傳 <c>null</c>。
    /// </summary>
    Task<TradeDto?> GetTradeAsync(long id, long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 更新指定交易（僅限本人資料）。<c>info.AccountId</c> 留空＝沿用原帳戶，帶值＝搬到該帳戶
    /// （僅限本人帳戶）。交易筆記以 <c>trade_id</c> 綁定，編輯不需處置筆記。
    /// 找不到交易或目標帳戶時回傳 <c>NotFound</c>。
    /// </summary>
    Task<UpdateTradeResult> UpdateTradeAsync(
        long id,
        SaveTradeInfo info,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// 刪除指定使用者的指定交易；成功回傳 <c>true</c>。
    /// </summary>
    /// <summary>
    /// 取得該使用者全部歷史的平均虧損（R 值的分母）與虧損筆數；無虧損時 AverageLoss 為 null。
    /// </summary>
    Task<AverageLossDto> GetAverageLossAsync(long userId, CancellationToken cancellationToken = default);

    Task<DeleteTradeResult> DeleteTradeAsync(long id, long userId, CancellationToken cancellationToken = default);
}
