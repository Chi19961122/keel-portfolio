using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Services.Trades;
using FluentAssertions;
using Xunit;

namespace Chi.TradeLog.Tests.Mcp;

/// <summary>
/// 交易統計純函式：定義需與前端 lib/metrics.ts、lib/outcomes.ts 一致。
/// </summary>
public class TradeStatsCalculatorTests
{
    private static readonly TimeZoneInfo Taipei = TimeZoneInfo.FindSystemTimeZoneById("Asia/Taipei");

    private static TradeDto Trade(
        long id, string date, decimal pnl, string symbol = "MNQ", string side = "Long",
        string? opened = null, string? closed = null, string[]? tags = null, string? source = "calculated")
        => new()
        {
            Id = id,
            AccountId = "a1",
            Symbol = symbol,
            Side = side,
            TradedOn = DateOnly.Parse(date),
            Pnl = pnl,
            PnlSource = source,
            OpenedAt = opened is null ? null : DateTimeOffset.Parse(opened),
            ClosedAt = closed is null ? null : DateTimeOffset.Parse(closed),
            HoldingMinutes = opened is not null && closed is not null
                ? (int)Math.Round((DateTimeOffset.Parse(closed) - DateTimeOffset.Parse(opened)).TotalMinutes)
                : null,
            Tags = tags ?? [],
        };

    private static readonly IReadOnlyList<TradeDto> Sample =
    [
        Trade(1, "2026-12-22", 77.32m, opened: "2026-12-22T22:31:00+08:00", closed: "2026-12-22T22:45:00+08:00", tags: ["breakout"]),
        Trade(2, "2026-12-22", -61.72m, side: "Short", opened: "2026-12-22T22:50:00+08:00", closed: "2026-12-22T23:02:00+08:00", tags: ["reversal"]),
        Trade(3, "2026-12-22", 38.66m, opened: "2026-12-22T23:05:00+08:00", closed: "2026-12-22T23:20:00+08:00", tags: ["reversal", "Reversal"]),
        Trade(4, "2026-12-23", 145.98m, symbol: "MES", side: "Short", opened: "2026-12-23T22:40:00+08:00", closed: "2026-12-23T23:10:00+08:00", tags: ["trend"]),
        Trade(5, "2026-12-24", -1m, symbol: "XYZ", source: null),
    ];

    /// <summary>
    /// 總覽數字與手算一致（同一組資料已在本機 MCP 實測比對）。
    /// </summary>
    [Fact]
    public void Summary_MatchesHandCalculation()
    {
        var stats = TradeStatsCalculator.Compute(Sample, 31.36m, null, Taipei);
        var summary = stats.Summary;

        summary.TradesCount.Should().Be(5);
        summary.WinsCount.Should().Be(3);
        summary.LossesCount.Should().Be(2);
        summary.WinRate.Should().Be(60m);
        summary.NetPnl.Should().Be(199.24m);
        summary.GrossWin.Should().Be(261.96m);
        summary.GrossLoss.Should().Be(62.72m);
        summary.ProfitFactor.Should().Be(4.18m);
        summary.AvgWin.Should().Be(87.32m);
        summary.AvgLoss.Should().Be(31.36m);
        summary.Expectancy.Should().Be(39.85m);
        summary.MaxDrawdown.Should().Be(-61.72m);
        summary.MaxWinStreak.Should().Be(2);
        summary.MaxLossStreak.Should().Be(1);
        summary.CurrentStreak.Should().Be(-1);
        summary.TradingDays.Should().Be(3);
        summary.BestDay!.Date.Should().Be(new DateOnly(2026, 12, 23));
        summary.WorstDay!.Pnl.Should().Be(-1m);
        summary.LegacyPnlCount.Should().Be(1);
        summary.OrderEstimated.Should().BeTrue("第 5 筆沒有平倉時間");
        summary.TotalR.Should().Be(6.35m);
        stats.Discipline.Should().BeNull();
    }

    /// <summary>
    /// 持平計入筆數但不算勝負、會中斷連續；沒有虧損時不算獲利因子與 R。
    /// </summary>
    [Fact]
    public void BreakEven_CountsInTotal_AndBreaksStreak()
    {
        IReadOnlyList<TradeDto> trades =
        [
            Trade(1, "2026-12-01", 10m, closed: "2026-12-01T10:00:00Z"),
            Trade(2, "2026-12-01", 0m, closed: "2026-12-01T11:00:00Z"),
            Trade(3, "2026-12-01", 20m, closed: "2026-12-01T12:00:00Z"),
        ];

        var summary = TradeStatsCalculator.Compute(trades, null, null, Taipei).Summary;

        summary.BreakEvenCount.Should().Be(1);
        summary.WinRate.Should().Be(66.7m);
        summary.MaxWinStreak.Should().Be(1);
        summary.ProfitFactor.Should().BeNull();
        summary.AvgR.Should().BeNull();
        summary.OrderEstimated.Should().BeFalse();
    }

    /// <summary>
    /// 回撤依平倉時間而非 ID 或交易日排序。
    /// </summary>
    [Fact]
    public void Drawdown_FollowsCloseTimeOrder()
    {
        IReadOnlyList<TradeDto> trades =
        [
            Trade(1, "2026-12-01", -50m, closed: "2026-12-01T15:00:00Z"),
            Trade(2, "2026-12-01", 100m, closed: "2026-12-01T09:00:00Z"),
            Trade(3, "2026-12-01", -30m, closed: "2026-12-01T16:00:00Z"),
        ];

        // 平倉順序：+100、-50、-30 → 高點 100 之後最低 20，回撤 -80。
        TradeStatsCalculator.Compute(trades, null, null, Taipei).Summary.MaxDrawdown.Should().Be(-80m);
    }

    /// <summary>
    /// 分組：標籤不分大小寫且同一筆不重複計、星期由週一排起、進場小時依指定時區。
    /// </summary>
    [Fact]
    public void Groups_AreKeyedAndOrdered()
    {
        var stats = TradeStatsCalculator.Compute(Sample, 31.36m, null, Taipei);

        stats.ByTag.Single(group => group.Key == "reversal").TradesCount.Should().Be(2);
        stats.ByWeekday.Select(group => group.Key).Should().Equal("Tuesday", "Wednesday", "Thursday");
        stats.ByEntryHour.Select(group => (group.Key, group.TradesCount)).Should().Equal(("22", 3), ("23", 1));
        stats.BySymbol.First().Key.Should().Be("MNQ");

        var newYork = TimeZoneInfo.FindSystemTimeZoneById("America/New_York");
        TradeStatsCalculator.Compute(Sample, null, null, newYork).ByEntryHour.Select(group => group.Key)
            .Should().Equal("09", "10");
    }

    /// <summary>
    /// 紀律：單日超過筆數上限、虧損後未滿等待時間再進場都會列出。
    /// </summary>
    [Fact]
    public void Discipline_FlagsOverTradingAndRevengeEntries()
    {
        var stats = TradeStatsCalculator.Compute(Sample, 31.36m, """{"maxTradesPerDay":2,"revengeMinutes":10}""", Taipei);

        stats.Discipline.Should().NotBeNull();
        stats.Discipline!.OverTradingDays.Should().ContainSingle(day => day.Date == new DateOnly(2026, 12, 22) && day.TradesCount == 3);
        var revenge = stats.Discipline.RevengeTrades.Should().ContainSingle().Subject;
        revenge.TradeId.Should().Be(3);
        revenge.PreviousLossTradeId.Should().Be(2);
        revenge.MinutesAfterLoss.Should().Be(3);
    }

    /// <summary>
    /// 規則 JSON 壞掉、值為 null 或非正數都視為停用，不讓統計失敗。
    /// </summary>
    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("not json")]
    [InlineData("[]")]
    [InlineData("""{"maxTradesPerDay":null,"revengeMinutes":0}""")]
    public void Discipline_IgnoresMissingOrInvalidRules(string? rules)
    {
        TradeStatsCalculator.Compute(Sample, null, rules, Taipei).Discipline.Should().BeNull();
    }
}
