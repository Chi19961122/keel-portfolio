using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Services.Settings;

namespace Chi.TradeLog.Services.Trades;

/// <summary>
/// 交易查詢與統計實作。資料一律經 <see cref="ITradeService"/> 以使用者範圍讀取，不直接碰 SQL。
/// </summary>
public class TradeStatsService : ITradeStatsService
{
    private readonly ITradeService _tradeService;
    private readonly ISettingsService _settingsService;

    /// <summary>
    /// 建立交易查詢與統計 Service。
    /// </summary>
    public TradeStatsService(ITradeService tradeService, ISettingsService settingsService)
    {
        _tradeService = tradeService;
        _settingsService = settingsService;
    }

    /// <summary>
    /// 依條件篩選交易，交易日新的在前。
    /// </summary>
    public async Task<IReadOnlyList<TradeDto>> FindTradesAsync(TradeFilterInfo info, CancellationToken cancellationToken = default)
    {
        var settings = await _settingsService.GetSettingsAsync(info.UserId, cancellationToken);
        var ownedAccountIds = settings.Platforms.SelectMany(platform => platform.Accounts).Select(account => account.Id).ToList();
        var accountIds = info.AccountIds.Count == 0
            ? ownedAccountIds
            : info.AccountIds.Where(ownedAccountIds.Contains).ToList();
        if (accountIds.Count == 0)
        {
            return [];
        }

        var trades = await _tradeService.GetTradesAsync(
            new TradeQueryInfo { UserId = info.UserId, AccountIds = accountIds },
            cancellationToken);

        var symbol = info.Symbol?.Trim();
        var tag = info.Tag?.Trim();
        return trades
            .Where(trade => info.From is null || trade.TradedOn >= info.From)
            .Where(trade => info.To is null || trade.TradedOn <= info.To)
            .Where(trade => string.IsNullOrEmpty(symbol) || string.Equals(trade.Symbol, symbol, StringComparison.OrdinalIgnoreCase))
            .Where(trade => string.IsNullOrEmpty(info.Side) || string.Equals(trade.Side, info.Side, StringComparison.OrdinalIgnoreCase))
            .Where(trade => string.IsNullOrEmpty(tag) || trade.Tags.Any(item => string.Equals(item.Trim(), tag, StringComparison.OrdinalIgnoreCase)))
            .OrderByDescending(trade => trade.TradedOn)
            .ThenByDescending(trade => trade.ClosedAt)
            .ThenByDescending(trade => trade.Id)
            .ToList();
    }

    /// <summary>
    /// 依條件計算統計與紀律檢核。
    /// </summary>
    public async Task<TradeStatsDto> GetStatsAsync(TradeFilterInfo info, TimeZoneInfo timeZone, CancellationToken cancellationToken = default)
    {
        var trades = await FindTradesAsync(info, cancellationToken);
        var averageLoss = await _tradeService.GetAverageLossAsync(info.UserId, cancellationToken);
        var rules = await _settingsService.GetDisciplineRulesAsync(info.UserId, cancellationToken);
        return TradeStatsCalculator.Compute(trades, averageLoss.AverageLoss, rules, timeZone);
    }
}
