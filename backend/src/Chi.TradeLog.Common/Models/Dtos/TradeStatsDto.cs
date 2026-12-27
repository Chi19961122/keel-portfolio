namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 交易統計結果（Dto）。金額單位為美元；勝率為 0–100 的百分比。
/// 定義與前端 <c>lib/metrics.ts</c>、<c>lib/outcomes.ts</c> 一致：持平計入總筆數但不算勝負，
/// 回撤與連勝敗依平倉時間排序（缺平倉時間時以交易日 UTC 日末估算）。
/// </summary>
public class TradeStatsDto
{
    /// <summary>
    /// 統計使用的時區（進場小時分組用）。
    /// </summary>
    public string TimeZone { get; init; } = string.Empty;

    /// <summary>
    /// R 值的分母：使用者全部歷史的平均虧損；沒有虧損紀錄時為 <c>null</c>，此時不計算 R。
    /// </summary>
    public decimal? AverageLossForR { get; init; }

    /// <summary>
    /// 總覽。
    /// </summary>
    public TradeStatsSummaryDto Summary { get; init; } = new();

    /// <summary>
    /// 依商品分組。
    /// </summary>
    public IReadOnlyList<TradeStatsGroupDto> BySymbol { get; init; } = [];

    /// <summary>
    /// 依方向分組。
    /// </summary>
    public IReadOnlyList<TradeStatsGroupDto> BySide { get; init; } = [];

    /// <summary>
    /// 依交易日的星期分組（Monday…Sunday）。
    /// </summary>
    public IReadOnlyList<TradeStatsGroupDto> ByWeekday { get; init; } = [];

    /// <summary>
    /// 依進場時間的小時分組（00–23，依 <see cref="TimeZone"/>）；沒有進場時間的交易不列入。
    /// </summary>
    public IReadOnlyList<TradeStatsGroupDto> ByEntryHour { get; init; } = [];

    /// <summary>
    /// 依標籤分組（一筆交易有多個標籤時會出現在多個群組）。
    /// </summary>
    public IReadOnlyList<TradeStatsGroupDto> ByTag { get; init; } = [];

    /// <summary>
    /// 紀律規則檢核；使用者沒有設定任何規則時為 <c>null</c>。
    /// </summary>
    public DisciplineReportDto? Discipline { get; init; }
}

/// <summary>
/// 交易統計總覽（Dto）。
/// </summary>
public class TradeStatsSummaryDto
{
    /// <summary>
    /// 交易筆數。
    /// </summary>
    public int TradesCount { get; init; }

    /// <summary>
    /// 獲利筆數（損益 &gt; 0）。
    /// </summary>
    public int WinsCount { get; init; }

    /// <summary>
    /// 虧損筆數（損益 &lt; 0）。
    /// </summary>
    public int LossesCount { get; init; }

    /// <summary>
    /// 持平筆數。
    /// </summary>
    public int BreakEvenCount { get; init; }

    /// <summary>
    /// 勝率（0–100）。
    /// </summary>
    public decimal WinRate { get; init; }

    /// <summary>
    /// 淨損益。
    /// </summary>
    public decimal NetPnl { get; init; }

    /// <summary>
    /// 總獲利。
    /// </summary>
    public decimal GrossWin { get; init; }

    /// <summary>
    /// 總虧損（正數）。
    /// </summary>
    public decimal GrossLoss { get; init; }

    /// <summary>
    /// 獲利因子＝總獲利 ÷ 總虧損；沒有虧損時為 <c>null</c>。
    /// </summary>
    public decimal? ProfitFactor { get; init; }

    /// <summary>
    /// 平均獲利；沒有獲利單時為 <c>null</c>。
    /// </summary>
    public decimal? AvgWin { get; init; }

    /// <summary>
    /// 平均虧損（正數）；沒有虧損單時為 <c>null</c>。
    /// </summary>
    public decimal? AvgLoss { get; init; }

    /// <summary>
    /// 盈虧比＝平均獲利 ÷ 平均虧損。
    /// </summary>
    public decimal? AvgWinLossRatio { get; init; }

    /// <summary>
    /// 期望值＝淨損益 ÷ 筆數。
    /// </summary>
    public decimal Expectancy { get; init; }

    /// <summary>
    /// 平均 R 值；無法計算 R 時為 <c>null</c>。
    /// </summary>
    public decimal? AvgR { get; init; }

    /// <summary>
    /// R 值合計；無法計算 R 時為 <c>null</c>。
    /// </summary>
    public decimal? TotalR { get; init; }

    /// <summary>
    /// 最大回撤（負數或 0），以區間內 0 起算的累積損益計算。
    /// </summary>
    public decimal MaxDrawdown { get; init; }

    /// <summary>
    /// 最長連勝筆數。
    /// </summary>
    public int MaxWinStreak { get; init; }

    /// <summary>
    /// 最長連敗筆數。
    /// </summary>
    public int MaxLossStreak { get; init; }

    /// <summary>
    /// 目前連勝（正）或連敗（負）筆數。
    /// </summary>
    public int CurrentStreak { get; init; }

    /// <summary>
    /// 有交易的日數。
    /// </summary>
    public int TradingDays { get; init; }

    /// <summary>
    /// 獲利的交易日數。
    /// </summary>
    public int ProfitableDays { get; init; }

    /// <summary>
    /// 最佳交易日。
    /// </summary>
    public TradeStatsDayDto? BestDay { get; init; }

    /// <summary>
    /// 最差交易日。
    /// </summary>
    public TradeStatsDayDto? WorstDay { get; init; }

    /// <summary>
    /// 平均持倉分鐘數（只計有持倉時間的交易）。
    /// </summary>
    public decimal? AvgHoldingMinutes { get; init; }

    /// <summary>
    /// 損益來源不明（舊資料，可能未扣費）的筆數。
    /// </summary>
    public int LegacyPnlCount { get; init; }

    /// <summary>
    /// 排序是否有估算（缺平倉時間或同時刻），影響回撤與連勝敗的精確度。
    /// </summary>
    public bool OrderEstimated { get; init; }
}

/// <summary>
/// 單日損益（Dto）。
/// </summary>
public class TradeStatsDayDto
{
    /// <summary>
    /// 交易日。
    /// </summary>
    public DateOnly Date { get; init; }

    /// <summary>
    /// 當日淨損益。
    /// </summary>
    public decimal Pnl { get; init; }

    /// <summary>
    /// 當日交易筆數。
    /// </summary>
    public int TradesCount { get; init; }
}

/// <summary>
/// 分組統計（Dto）。
/// </summary>
public class TradeStatsGroupDto
{
    /// <summary>
    /// 分組鍵（商品代號、方向、星期、小時或標籤）。
    /// </summary>
    public string Key { get; init; } = string.Empty;

    /// <summary>
    /// 交易筆數。
    /// </summary>
    public int TradesCount { get; init; }

    /// <summary>
    /// 勝率（0–100）。
    /// </summary>
    public decimal WinRate { get; init; }

    /// <summary>
    /// 淨損益。
    /// </summary>
    public decimal NetPnl { get; init; }

    /// <summary>
    /// 獲利因子；沒有虧損時為 <c>null</c>。
    /// </summary>
    public decimal? ProfitFactor { get; init; }

    /// <summary>
    /// 期望值。
    /// </summary>
    public decimal Expectancy { get; init; }

    /// <summary>
    /// 平均 R 值；無法計算 R 時為 <c>null</c>。
    /// </summary>
    public decimal? AvgR { get; init; }
}

/// <summary>
/// 紀律規則檢核結果（Dto）。
/// </summary>
public class DisciplineReportDto
{
    /// <summary>
    /// 每日最多交易筆數；未設定為 <c>null</c>。
    /// </summary>
    public int? MaxTradesPerDay { get; init; }

    /// <summary>
    /// 虧損後至少要等待的分鐘數；未設定為 <c>null</c>。
    /// </summary>
    public int? RevengeMinutes { get; init; }

    /// <summary>
    /// 超過每日筆數上限的日子。
    /// </summary>
    public IReadOnlyList<TradeStatsDayDto> OverTradingDays { get; init; } = [];

    /// <summary>
    /// 虧損後未滿等待時間就再進場的交易。
    /// </summary>
    public IReadOnlyList<RevengeTradeDto> RevengeTrades { get; init; } = [];
}

/// <summary>
/// 虧損後過快再進場的交易（Dto）。
/// </summary>
public class RevengeTradeDto
{
    /// <summary>
    /// 再進場的交易 ID。
    /// </summary>
    public long TradeId { get; init; }

    /// <summary>
    /// 交易日。
    /// </summary>
    public DateOnly Date { get; init; }

    /// <summary>
    /// 前一筆虧損交易的 ID。
    /// </summary>
    public long PreviousLossTradeId { get; init; }

    /// <summary>
    /// 距前一筆虧損平倉的分鐘數。
    /// </summary>
    public int MinutesAfterLoss { get; init; }

    /// <summary>
    /// 這筆再進場交易的損益。
    /// </summary>
    public decimal Pnl { get; init; }
}
