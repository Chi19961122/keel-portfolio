using System.Text.Json;
using Chi.TradeLog.Common.Models.Dtos;

namespace Chi.TradeLog.Services.Trades;

/// <summary>
/// 交易統計的純函式計算（不碰資料庫，方便單元測試）。
/// 定義與前端 <c>lib/metrics.ts</c>、<c>lib/outcomes.ts</c> 一致：
/// 損益 &gt; 0 才是勝單、持平計入總筆數；金額以 decimal 精確累加（等同前端的「換成分再加」）；
/// 回撤與連勝敗依平倉瞬間排序，缺平倉時間時放在交易日 UTC 日末，同時刻以 ID 決定先後。
/// </summary>
public static class TradeStatsCalculator
{
    /// <summary>
    /// 計算統計結果。
    /// </summary>
    /// <param name="trades">已篩選的交易。</param>
    /// <param name="averageLossForR">R 值分母（全部歷史平均虧損）；<c>null</c> 或 0 時不算 R。</param>
    /// <param name="disciplineRulesJson">紀律規則 JSON（如 <c>{"maxTradesPerDay":5,"revengeMinutes":30}</c>）。</param>
    /// <param name="timeZone">進場小時分組使用的時區。</param>
    public static TradeStatsDto Compute(
        IReadOnlyList<TradeDto> trades,
        decimal? averageLossForR,
        string? disciplineRulesJson,
        TimeZoneInfo timeZone)
    {
        var (ordered, estimated) = OrderByClose(trades);
        var rDenominator = averageLossForR is > 0 ? averageLossForR : null;

        return new TradeStatsDto
        {
            TimeZone = timeZone.Id,
            AverageLossForR = rDenominator,
            Summary = BuildSummary(ordered, estimated, rDenominator),
            BySymbol = BuildGroups(ordered, trade => [trade.Symbol], rDenominator),
            BySide = BuildGroups(ordered, trade => [trade.Side], rDenominator),
            ByWeekday = BuildGroups(ordered, trade => [trade.TradedOn.DayOfWeek.ToString()], rDenominator,
                // 週一排第一、週日排最後。
                keyOrder: key => ((int)Enum.Parse<DayOfWeek>(key) + 6) % 7),
            ByEntryHour = BuildGroups(ordered, trade => trade.OpenedAt is { } opened
                    ? [TimeZoneInfo.ConvertTime(opened, timeZone).Hour.ToString("00")]
                    : [], rDenominator,
                keyOrder: key => int.Parse(key)),
            ByTag = BuildGroups(ordered, trade => trade.Tags.Select(tag => tag.Trim()).Where(tag => tag.Length > 0)
                .Distinct(StringComparer.OrdinalIgnoreCase).ToArray(), rDenominator),
            Discipline = BuildDiscipline(trades, disciplineRulesJson),
        };
    }

    /// <summary>
    /// 依平倉瞬間排序；回傳是否有估算（缺平倉時間或同時刻）。
    /// </summary>
    internal static (IReadOnlyList<TradeDto> Ordered, bool Estimated) OrderByClose(IReadOnlyList<TradeDto> trades)
    {
        var estimated = false;
        var keyed = trades.Select(trade =>
        {
            if (trade.ClosedAt is { } closed)
            {
                return (Trade: trade, Ticks: closed.UtcTicks);
            }

            estimated = true;
            var endOfDay = new DateTimeOffset(trade.TradedOn.ToDateTime(new TimeOnly(23, 59, 59, 999)), TimeSpan.Zero);
            return (Trade: trade, Ticks: endOfDay.UtcTicks);
        }).OrderBy(entry => entry.Ticks).ThenBy(entry => entry.Trade.Id).ToList();

        for (var index = 1; index < keyed.Count; index++)
        {
            if (keyed[index].Ticks == keyed[index - 1].Ticks)
            {
                estimated = true;
            }
        }

        return (keyed.Select(entry => entry.Trade).ToList(), estimated);
    }

    private static TradeStatsSummaryDto BuildSummary(IReadOnlyList<TradeDto> ordered, bool estimated, decimal? rDenominator)
    {
        var outcome = Summarize(ordered, rDenominator);

        // 回撤：0 起算累積損益，高點到之後最低點的最大落差。
        decimal running = 0, peak = 0, maxDrawdown = 0;
        // 連勝敗：持平中斷連續。
        int current = 0, maxWin = 0, maxLoss = 0;
        foreach (var trade in ordered)
        {
            running += trade.Pnl;
            if (running >= peak)
            {
                peak = running;
            }
            else if (running - peak < maxDrawdown)
            {
                maxDrawdown = running - peak;
            }

            current = trade.Pnl switch
            {
                0 => 0,
                > 0 => Math.Max(0, current) + 1,
                _ => Math.Min(0, current) - 1,
            };
            maxWin = Math.Max(maxWin, current);
            maxLoss = Math.Max(maxLoss, -current);
        }

        var days = ordered.GroupBy(trade => trade.TradedOn)
            .Select(group => new TradeStatsDayDto
            {
                Date = group.Key,
                Pnl = group.Sum(trade => trade.Pnl),
                TradesCount = group.Count(),
            })
            .OrderBy(day => day.Date)
            .ToList();
        var holding = ordered.Where(trade => trade.HoldingMinutes is not null).Select(trade => (decimal)trade.HoldingMinutes!.Value).ToList();

        return new TradeStatsSummaryDto
        {
            TradesCount = outcome.TradesCount,
            WinsCount = outcome.WinsCount,
            LossesCount = outcome.LossesCount,
            BreakEvenCount = outcome.TradesCount - outcome.WinsCount - outcome.LossesCount,
            WinRate = outcome.WinRate,
            NetPnl = outcome.NetPnl,
            GrossWin = outcome.GrossWin,
            GrossLoss = outcome.GrossLoss,
            ProfitFactor = outcome.ProfitFactor,
            AvgWin = outcome.AvgWin,
            AvgLoss = outcome.AvgLoss,
            AvgWinLossRatio = outcome.AvgWin is { } win && outcome.AvgLoss is > 0 ? Round(win / outcome.AvgLoss.Value) : null,
            Expectancy = outcome.Expectancy,
            AvgR = outcome.AvgR,
            TotalR = outcome.TotalR,
            MaxDrawdown = maxDrawdown,
            MaxWinStreak = maxWin,
            MaxLossStreak = maxLoss,
            CurrentStreak = current,
            TradingDays = days.Count,
            ProfitableDays = days.Count(day => day.Pnl > 0),
            // 同額取最早的一天，與前端「第一個遇到者勝出」一致（前端依交易日遍歷）。
            BestDay = days.Count == 0 ? null : days.Aggregate((best, day) => day.Pnl > best.Pnl ? day : best),
            WorstDay = days.Count == 0 ? null : days.Aggregate((worst, day) => day.Pnl < worst.Pnl ? day : worst),
            AvgHoldingMinutes = holding.Count == 0 ? null : Math.Round(holding.Average(), 1, MidpointRounding.AwayFromZero),
            LegacyPnlCount = ordered.Count(trade => trade.PnlSource is null or "legacy"),
            OrderEstimated = estimated,
        };
    }

    private static IReadOnlyList<TradeStatsGroupDto> BuildGroups(
        IReadOnlyList<TradeDto> ordered,
        Func<TradeDto, IReadOnlyList<string>> keys,
        decimal? rDenominator,
        Func<string, int>? keyOrder = null)
    {
        var groups = ordered
            .SelectMany(trade => keys(trade).Select(key => (Key: key, Trade: trade)))
            .GroupBy(entry => entry.Key, StringComparer.OrdinalIgnoreCase)
            .Select(group =>
            {
                var outcome = Summarize(group.Select(entry => entry.Trade).ToList(), rDenominator);
                return new TradeStatsGroupDto
                {
                    Key = group.First().Key,
                    TradesCount = outcome.TradesCount,
                    WinRate = outcome.WinRate,
                    NetPnl = outcome.NetPnl,
                    ProfitFactor = outcome.ProfitFactor,
                    Expectancy = outcome.Expectancy,
                    AvgR = outcome.AvgR,
                };
            });

        return keyOrder is null
            ? groups.OrderByDescending(group => group.TradesCount).ThenBy(group => group.Key, StringComparer.Ordinal).ToList()
            : groups.OrderBy(group => keyOrder(group.Key)).ToList();
    }

    private static Outcome Summarize(IReadOnlyList<TradeDto> trades, decimal? rDenominator)
    {
        int wins = 0, losses = 0;
        decimal grossWin = 0, grossLoss = 0;
        foreach (var trade in trades)
        {
            if (trade.Pnl > 0)
            {
                wins++;
                grossWin += trade.Pnl;
            }
            else if (trade.Pnl < 0)
            {
                losses++;
                grossLoss -= trade.Pnl;
            }
        }

        var count = trades.Count;
        var net = grossWin - grossLoss;
        decimal? totalR = rDenominator is { } denominator && count > 0
            ? trades.Sum(trade => trade.Pnl / denominator)
            : null;

        return new Outcome(
            TradesCount: count,
            WinsCount: wins,
            LossesCount: losses,
            WinRate: count == 0 ? 0 : Math.Round((decimal)wins / count * 100, 1, MidpointRounding.AwayFromZero),
            NetPnl: net,
            GrossWin: grossWin,
            GrossLoss: grossLoss,
            ProfitFactor: grossLoss == 0 ? null : Round(grossWin / grossLoss),
            AvgWin: wins == 0 ? null : Round(grossWin / wins),
            AvgLoss: losses == 0 ? null : Round(grossLoss / losses),
            Expectancy: count == 0 ? 0 : Round(net / count),
            AvgR: totalR is { } sumR ? Round(sumR / count) : null,
            TotalR: totalR is { } total ? Round(total) : null);
    }

    private static DisciplineReportDto? BuildDiscipline(IReadOnlyList<TradeDto> trades, string? rulesJson)
    {
        var (maxTradesPerDay, revengeMinutes) = ParseRules(rulesJson);
        if (maxTradesPerDay is null && revengeMinutes is null)
        {
            return null;
        }

        var overTrading = maxTradesPerDay is { } max
            ? trades.GroupBy(trade => trade.TradedOn)
                .Where(group => group.Count() > max)
                .Select(group => new TradeStatsDayDto { Date = group.Key, Pnl = group.Sum(trade => trade.Pnl), TradesCount = group.Count() })
                .OrderBy(day => day.Date)
                .ToList()
            : [];

        var revenge = new List<RevengeTradeDto>();
        if (revengeMinutes is { } wait)
        {
            var losses = trades.Where(trade => trade.Pnl < 0 && trade.ClosedAt is not null)
                .OrderBy(trade => trade.ClosedAt!.Value.UtcTicks)
                .ToList();
            foreach (var trade in trades.Where(trade => trade.OpenedAt is not null).OrderBy(trade => trade.OpenedAt!.Value.UtcTicks))
            {
                var opened = trade.OpenedAt!.Value;
                var previousLoss = losses.LastOrDefault(loss => loss.Id != trade.Id && loss.ClosedAt!.Value <= opened);
                if (previousLoss is null)
                {
                    continue;
                }

                var minutes = (opened - previousLoss.ClosedAt!.Value).TotalMinutes;
                if (minutes < wait)
                {
                    revenge.Add(new RevengeTradeDto
                    {
                        TradeId = trade.Id,
                        Date = trade.TradedOn,
                        PreviousLossTradeId = previousLoss.Id,
                        MinutesAfterLoss = (int)Math.Floor(minutes),
                        Pnl = trade.Pnl,
                    });
                }
            }
        }

        return new DisciplineReportDto
        {
            MaxTradesPerDay = maxTradesPerDay,
            RevengeMinutes = revengeMinutes,
            OverTradingDays = overTrading,
            RevengeTrades = revenge,
        };
    }

    /// <summary>
    /// 解析紀律規則 JSON；格式不符或值為 null 的規則視為停用。
    /// </summary>
    internal static (int? MaxTradesPerDay, int? RevengeMinutes) ParseRules(string? rulesJson)
    {
        if (string.IsNullOrWhiteSpace(rulesJson))
        {
            return (null, null);
        }

        try
        {
            using var document = JsonDocument.Parse(rulesJson);
            if (document.RootElement.ValueKind != JsonValueKind.Object)
            {
                return (null, null);
            }

            return (ReadPositiveInt(document.RootElement, "maxTradesPerDay"), ReadPositiveInt(document.RootElement, "revengeMinutes"));
        }
        catch (JsonException)
        {
            return (null, null);
        }
    }

    private static int? ReadPositiveInt(JsonElement root, string name)
        => root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.Number
           && value.TryGetInt32(out var number) && number > 0
            ? number
            : null;

    private static decimal Round(decimal value) => Math.Round(value, 2, MidpointRounding.AwayFromZero);

    private record Outcome(
        int TradesCount,
        int WinsCount,
        int LossesCount,
        decimal WinRate,
        decimal NetPnl,
        decimal GrossWin,
        decimal GrossLoss,
        decimal? ProfitFactor,
        decimal? AvgWin,
        decimal? AvgLoss,
        decimal Expectancy,
        decimal? AvgR,
        decimal? TotalR);
}
