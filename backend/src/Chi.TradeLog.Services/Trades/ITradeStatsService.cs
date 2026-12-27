using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;

namespace Chi.TradeLog.Services.Trades;

/// <summary>
/// 交易查詢與統計（供 AI 工具使用）：依日期、帳戶、商品、方向、標籤篩選，並計算統計與紀律檢核。
/// </summary>
public interface ITradeStatsService
{
    /// <summary>
    /// 依條件篩選交易，交易日新的在前；帳戶條件含不屬於使用者的 ID 時，那些 ID 會被忽略。
    /// </summary>
    Task<IReadOnlyList<TradeDto>> FindTradesAsync(TradeFilterInfo info, CancellationToken cancellationToken = default);

    /// <summary>
    /// 依條件計算統計。R 值分母採使用者全部歷史的平均虧損（與前端一致），不受篩選影響。
    /// </summary>
    Task<TradeStatsDto> GetStatsAsync(TradeFilterInfo info, TimeZoneInfo timeZone, CancellationToken cancellationToken = default);
}
