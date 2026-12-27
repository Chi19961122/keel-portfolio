import { describe, expect, it } from 'vitest';
import { makeTrade } from '@/test/factories';
import { historicalLoss, summarizeOutcomes, pnlColor } from './outcomes';
import { buildCalendar, buildEquityData, buildRadarAxes, computeKpis, tradeScore } from './metrics';
import { buildWeeklyReport } from './weeklyReport';
import { buildHourlyStats, buildStrategyStats, buildWeekdayWinRate } from './reports';
import { dayStatsByDate } from './journalFeed';
import { todayISO } from './today';

const date = todayISO();
const sample = (amounts: number[]) => amounts.map((pnl, i) => makeTrade({
  id: String(i), date, pnl, tags: ['test'], openedAt: date + 'T08:10:00Z',
}));

describe('持平獨立計數，分母含全部交易', () => {
  it.each([
    { amounts: [] as number[], w: 0, l: 0, b: 0, pf: null, rate: 0, streak: 0 },
    { amounts: [20, 31], w: 2, l: 0, b: 0, pf: null, rate: 100, streak: 2 },
    { amounts: [-100, -100], w: 0, l: 2, b: 0, pf: 0, rate: 0, streak: -2 },
    { amounts: [0], w: 0, l: 0, b: 1, pf: null, rate: 0, streak: 0 },
    { amounts: [10, 0, -5, 0], w: 1, l: 1, b: 2, pf: 2, rate: 25, streak: 0 },
  ])('損益 $amounts，勝率 $rate', ({ amounts, w, l, b, pf, rate, streak }) => {
    const trades = sample(amounts);
    const stats = computeKpis(trades, []);
    expect(stats).toMatchObject({
      tradesCount: amounts.length, winsCount: w, lossesCount: l, breakEvenCount: b, winRate: rate,
      currentStreak: streak, profitFactor: pf,
    });
    expect(stats.expectancy).toBeCloseTo(amounts.length ? stats.netPnl / amounts.length : 0);
    const week = buildWeeklyReport(trades, [], { from: date, to: date });
    expect(week.winRate).toBe(rate);
    expect(week.breakEvenCount).toBe(b);
    if (!amounts.length) return;
    expect(dayStatsByDate(trades).get(date)?.winRate).toBe(rate);
    const calendar = buildCalendar(0, trades);
    expect(calendar.cells.find((cell) => cell.hasData)?.wins).toBe(w);
    expect(calendar.weeks.find((wk) => wk.stat.hasData)?.stat.winRate).toBe(rate);
    expect(buildWeekdayWinRate(trades).find((d) => d.count)?.winRate).toBe(rate);
    expect(buildHourlyStats(trades).buckets[0].winRate).toBe(rate);
    expect(buildStrategyStats(trades)[0].winRate).toBe(rate);
  });

  it('平均獲利與虧損各自只計正負，持平中斷連勝及連敗', () => {
    const kpis = computeKpis(sample([12, 0, 10, -5, 0, -7]), []);
    expect(kpis).toMatchObject({ maxWinStreak: 1, maxLossStreak: 1, avgWin: 11, avgLoss: 6 });
    expect(summarizeOutcomes(sample([0, 0]))).toMatchObject({ avgWin: null, avgLoss: null, avgWL: null });
    expect(pnlColor(0)).toBe('var(--ink)');
  });

  it('正負分位相抵時，日、週、月、權益曲線與一致性都不留下假盈虧', () => {
    const trades = sample([0.1, 0.2, -0.3]);
    expect(computeKpis(trades, [])).toMatchObject({ netPnl: 0, consistency: 0 });
    expect(buildCalendar(0, trades).weeks.find((wk) => wk.stat.hasData)?.stat.pnl).toBe(0);
    expect(buildWeeklyReport(trades, [], { from: date, to: date }).netPnl).toBe(0);
    expect(dayStatsByDate(trades).get(date)?.pnl).toBe(0);
    expect(buildEquityData(trades, 'all', 'en').current).toBe(0);
  });

  it('無分母的軸從圖形及平均分排除，全勝不會被零分拉低', () => {
    const axes = buildRadarAxes(computeKpis(sample([20, 31]), []), 'zh');
    expect(axes.filter((a) => a.score === null).map((a) => a.label)).toEqual(['Profit Factor', 'Avg W/L']);
    expect(tradeScore(axes)).toBe(100);
    expect(tradeScore(buildRadarAxes(computeKpis([], []), 'zh'))).toBeNull();
    expect(tradeScore(buildRadarAxes(computeKpis(sample([0]), []), 'zh'))).toBeNull();
  });
});

describe('R 倍數分母與後端平均虧損一致', () => {
  it('依整數分加總，平均半分進位，無虧損無分母', () => {
    expect(historicalLoss([{ pnl: -3 }, { pnl: 22 }, { pnl: -3.01 }])).toEqual({ averageLoss: 3.01, losingTradeCount: 2 });
    expect(historicalLoss([{ pnl: 0 }, { pnl: 42.5 }])).toEqual({ averageLoss: null, losingTradeCount: 0 });
  });
});
