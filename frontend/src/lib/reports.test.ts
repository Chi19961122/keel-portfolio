import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeTrade } from '@/test/factories';
import {
  buildHoldingDistribution,
  buildHourlyStats,
  buildMonthlyPerformance,
  buildRDistribution,
  buildStrategyStats,
  buildSymbolPnl,
  buildWeekdayWinRate,
} from './reports';
import { setTodayForTesting } from './today';

// 注入固定「今天」（2026-07-04）讓測試具確定性。
beforeAll(() => setTodayForTesting(new Date(2026, 6, 4)));
afterAll(() => setTodayForTesting(null));

const trades = [
  makeTrade({ sym: 'AAPL', pnl: 100, tags: ['breakout'], holdingMinutes: 10 }),
  makeTrade({ sym: 'AAPL', pnl: -50, tags: ['breakout'], holdingMinutes: 120 }),
  makeTrade({ sym: 'TSLA', pnl: 200, tags: ['trend'], holdingMinutes: 600 }),
];
// 對應上面唯一的虧損交易（-50）：averageLoss = 50，讓三筆都能算出 R（2026-07 改版）。
const averageLoss = 50;

it('可從缺少樣本的計數補進出場，先處理同筆缺少的欄位，僅有持倉分鐘不算時間戳', () => {
  const noTimes = makeTrade({ id: 'a', openedAt: null, closedAt: null, holdingMinutes: 20 });
  const entryOnly = makeTrade({ ...noTimes, id: 'b', openedAt: '2026-07-01T05:02:00Z' });
  const valid = makeTrade({ ...entryOnly, id: 'c', closedAt: '2026-07-01T05:04:00Z' });
  const choices = [valid, entryOnly, noTimes];
  expect(buildHoldingDistribution(choices, 'zh').missing).toEqual({ trade: entryOnly, field: 'exitTime' });
  expect(buildHourlyStats(choices).missing).toEqual({ trade: noTimes, field: 'entryTime' });
  expect(buildHoldingDistribution([valid], 'en').missing).toBeNull();
  expect(buildHourlyStats([entryOnly]).missing).toBeNull();
  expect(buildHoldingDistribution([{ ...valid, closedAt: '2026-07-01T05:01:00Z' }], 'en').missing?.field).toBe('exitTime');
  expect(buildHoldingDistribution([{ ...valid, openedAt: 'invalid' }], 'en').missing?.field).toBe('entryTime');
});

describe('buildSymbolPnl', () => {
  it('包含全部商品，依絕對值、代碼排序。明細不重複，正負小數相抵為零', () => {
    const list = [101, -104, 102, 103, -103, 105, -10.5, 0.1, 0.2, -0.3]
      .map((pnl, i) => makeTrade({ sym: 'S' + Math.min(i, 7), pnl }));
    const groups = buildSymbolPnl(list);
    expect(groups.map((x) => x.sym)).toEqual(['S5', 'S1', 'S3', 'S4', 'S2', 'S0', 'S6', 'S7']);
    expect(groups.at(-1)?.pnl).toBe(0);
    expect(groups.at(-1)?.trades).toEqual(list.slice(-3));
    expect(groups.flatMap((x) => x.trades)).toHaveLength(list.length);
    expect(buildSymbolPnl([...list].reverse()).map((x) => x.sym)).toEqual(groups.map((x) => x.sym));
  });

  it('sums P&L per symbol and sorts by absolute value', () => {
    const result = buildSymbolPnl(trades);
    expect(result.map(({ sym, pnl }) => ({ sym, pnl }))).toEqual([
      { sym: 'TSLA', pnl: 200 },
      { sym: 'AAPL', pnl: 50 },
    ]);
  });
});

describe('buildRDistribution', () => {
  it('以尚未捨入的比值分組，微小虧損與 0.4999R 不跨過上界', () => {
    const pnl = [-151, -150, -100, -50, -0.01, 0, 49.49, 49.99, 100, 150, 200, 249.45, 250, 1130];
    const groups = buildRDistribution(pnl.map((value) => makeTrade({ pnl: value })), 100);
    expect(groups.map((g) => g.label)).toEqual([
      'R < −1.5', '−1.5 ≤ R < −1', '−1 ≤ R < −0.5', '−0.5 ≤ R < 0', '0 ≤ R < 0.5',
      '0.5 ≤ R < 1', '1 ≤ R < 1.5', '1.5 ≤ R < 2', '2 ≤ R < 2.5', 'R ≥ 2.5',
    ]);
    expect(groups.map((g) => g.trades.length)).toEqual([1, 1, 1, 2, 3, 0, 1, 1, 2, 2]);
    expect(groups[3].trades.map((t) => t.pnl)).toEqual([-50, -0.01]);
    expect(groups[4].trades.map((t) => t.pnl)).toEqual([0, 49.49, 49.99]);
    expect(groups.flatMap((g) => g.trades.map((tr) => tr.pnl))).toEqual(pnl);
    expect(groups.at(-1)?.pnl).toBe(1380);
  });

  it('每個邊界相差一分都分得出來，整數分位可以精確落在邊界', () => {
    for (const [index, edge] of [-1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5].entries()) {
      const pnl = [edge * 100 - 0.01, edge * 100, edge * 100 + 0.01];
      const groups = buildRDistribution(pnl.map((value) => makeTrade({ pnl: value })), 100);
      expect(groups[index].trades.map((t) => t.pnl)).toEqual(pnl.slice(0, 1));
      expect(groups[index + 1].trades.map((t) => t.pnl)).toEqual(pnl.slice(1));
    }
  });

  it('bucket counts sum to the number of trades', () => {
    const buckets = buildRDistribution(trades, averageLoss);
    const total = buckets.reduce((s, b) => s + b.trades.length, 0);
    expect(total).toBe(trades.length);
  });

  it('averageLoss 為 null（尚無虧損交易）時全部排除，不塞進任何一桶', () => {
    const buckets = buildRDistribution(trades, null);
    const total = buckets.reduce((s, b) => s + b.trades.length, 0);
    expect(total).toBe(0);
  });
});

describe('buildHourlyStats', () => {
  it('buckets only timestamped trades by entry hour and excludes the rest', () => {
    const mixed = [
      makeTrade({ pnl: 100, openedAt: '2026-07-03T09:15:00' }),
      makeTrade({ pnl: -40, openedAt: '2026-07-03T09:45:00' }),
      makeTrade({ pnl: 60, openedAt: '2026-07-03T14:05:00' }),
      makeTrade({ pnl: 999 }), // 無時間戳 → 排除
    ];
    const stats = buildHourlyStats(mixed);
    expect(stats.sampleCount).toBe(3);
    expect(stats.totalCount).toBe(4);
    expect(stats.buckets).toEqual([
      { hour: 9, count: 2, winRate: 50, pnl: 60 }, // 100 - 40
      { hour: 14, count: 1, winRate: 100, pnl: 60 },
    ]);
  });

  it('returns empty buckets when no trades have timestamps', () => {
    const stats = buildHourlyStats(trades);
    expect(stats.sampleCount).toBe(0);
    expect(stats.buckets).toEqual([]);
  });
});

describe('buildHoldingDistribution', () => {
  it('用有效的實際持倉時間分桶，邊界由下一區間起算，8 小時以上不誤標成一天', () => {
    const openedAt = '2026-05-04T00:00:00Z';
    const trades = [
      '00:14:59.999999', '00:15:00', '00:59:59', '01:00:00', '03:59:59', '04:00:00', '08:00:00', '10:00:00',
    ].map((time) => makeTrade({ openedAt, closedAt: `2026-05-04T${time}Z` }));
    const { buckets } = buildHoldingDistribution(trades, 'en');
    expect(buckets.map((b) => b.count)).toEqual([1, 2, 2, 1, 2]);
    expect(buckets[4].label).toBe('≥8h');
    expect(buildHoldingDistribution(trades, 'zh').buckets[4].label).toBe('≥8時');
  });

  it('平均持倉由原始秒數算完才顯示分鐘，小於一分鐘不顯示為零', () => {
    const openedAt = '2026-05-04T00:00:00Z';
    const short = makeTrade({ openedAt, closedAt: '2026-05-04T00:00:11Z' });
    expect(buildHoldingDistribution([short], 'en').avgText).toBe('<1m');
    expect(buildHoldingDistribution([short], 'zh').avgText).toBe('<1分');
  });

  it('不合法與逆序的持倉不污染平均值。進場時段只要求進場時刻有效', () => {
    const trades = [
      makeTrade({ openedAt: '2026-05-04T00:00:00Z', closedAt: '2026-05-04T00:05:00Z' }),
      makeTrade({ openedAt: '2026-05-04T00:00:00.000154Z', closedAt: '2026-05-04T00:00:00.000153Z' }),
      makeTrade({ openedAt: 'typo', closedAt: '2026-05-04T00:05:00Z' }),
      makeTrade({ openedAt: '2026-05-04T00:00:00Z', closedAt: 'typo' }),
    ];
    expect(buildHoldingDistribution(trades, 'zh')).toMatchObject({ avgText: '5分', sampleCount: 1, totalCount: 4 });
    const hourly = buildHourlyStats(trades);
    expect(hourly.sampleCount).toBe(3);
    expect(hourly.buckets).toHaveLength(1);
  });

  it('derives holding minutes from opened/closed timestamps and produces 5 buckets summing to sample count', () => {
    const withTimestamps = [
      makeTrade({ openedAt: '2026-07-01T09:00:00', closedAt: '2026-07-01T09:10:00' }), // 10 分
      makeTrade({ openedAt: '2026-07-01T09:00:00', closedAt: '2026-07-01T11:00:00' }), // 120 分
      makeTrade({ openedAt: '2026-07-01T09:00:00', closedAt: '2026-07-01T19:00:00' }), // 600 分
    ];
    const { buckets, avgText, sampleCount, totalCount } = buildHoldingDistribution(withTimestamps, 'en');
    expect(buckets).toHaveLength(5);
    expect(buckets.reduce((s, b) => s + b.count, 0)).toBe(3);
    expect(avgText).toMatch(/\d/);
    expect(sampleCount).toBe(3);
    expect(totalCount).toBe(3);
  });

  it('excludes trades missing either timestamp from buckets, average, and sample count', () => {
    const mixed = [
      makeTrade({ pnl: 100, openedAt: '2026-07-01T09:00:00', closedAt: '2026-07-01T09:10:00' }),
      makeTrade({ pnl: -40, openedAt: '2026-07-01T09:00:00', closedAt: '2026-07-01T11:00:00' }),
      makeTrade({ pnl: 999, openedAt: null, closedAt: null }), // 無時間戳 → 排除
    ];
    const { buckets, sampleCount, totalCount } = buildHoldingDistribution(mixed, 'en');
    expect(buckets.reduce((s, b) => s + b.count, 0)).toBe(2);
    expect(sampleCount).toBe(2);
    expect(totalCount).toBe(3);
  });

  it('treats holdingMinutes as untrustworthy without timestamps (demo-seed shape): excludes it as a sample', () => {
    // 示範資料的形狀：有 holdingMinutes（維持展示用途）但完全沒有時間戳。
    // 不能讓它被當成一筆合法樣本，否則本卡片會顯示看似合理的分布，
    // 跟同頁誠實顯示「樣本 0」的進場時段分析自相矛盾。
    const seedShaped = [
      makeTrade({ pnl: 500, holdingMinutes: 150, openedAt: null, closedAt: null }),
      makeTrade({ pnl: -200, holdingMinutes: 90, openedAt: null, closedAt: null }),
    ];
    const { sampleCount, totalCount, avgText } = buildHoldingDistribution(seedShaped, 'en');
    expect(sampleCount).toBe(0);
    expect(totalCount).toBe(2);
    expect(avgText).toBe('0m');
  });

  it('returns sampleCount 0 and a zero-based average when no trades have timestamps', () => {
    const noTimestamps = [makeTrade({ pnl: 100 }), makeTrade({ pnl: -40 })];
    const { sampleCount, totalCount, avgText } = buildHoldingDistribution(noTimestamps, 'en');
    expect(sampleCount).toBe(0);
    expect(totalCount).toBe(2);
    expect(avgText).toBe('0m');
  });
});

describe('buildStrategyStats', () => {
  it('同一筆交易重複的策略和事件只各算一次', () => {
    const rows = buildStrategyStats([
      makeTrade({ pnl: 20, tags: ['trend', 'trend', 'news', 'news'] }),
      makeTrade({ pnl: -10, tags: ['trend'] }),
    ]);
    expect(rows).toMatchObject([
      { tag: 'trend', count: 2, winRate: 50, avgPnl: 5 },
      { tag: 'news', count: 1, winRate: 100, avgPnl: 20 },
    ]);
  });

  it('groups by tag with win rate and avg P&L', () => {
    const stats = buildStrategyStats(trades);
    const breakout = stats.find((s) => s.tag === 'breakout');
    expect(breakout?.count).toBe(2);
    expect(breakout?.winRate).toBe(50); // 1 of 2 profitable
    expect(breakout?.avgPnl).toBe(25); // (100 + -50) / 2
    expect(stats.find((s) => s.tag === 'trend')?.count).toBe(1);
  });
});

describe('buildWeekdayWinRate', () => {
  it('returns 7 weekday entries', () => {
    expect(buildWeekdayWinRate(trades)).toHaveLength(7);
  });
});

describe('buildMonthlyPerformance', () => {
  it('跨年不重複使用同名標籤，金額可核對至美分', () => {
    const rows = [
      makeTrade({ date: '2026-02-01', pnl: -10.5 }),
      makeTrade({ date: '2025-02-01', pnl: 0.1 }),
      makeTrade({ date: '2025-02-02', pnl: 0.2 }),
    ];
    expect(buildMonthlyPerformance(rows, 'en')).toEqual([
      { month: '2025-02', label: '2025-02', pnl: 0.3, count: 2 },
      { month: '2026-02', label: '2026-02', pnl: -10.5, count: 1 },
    ]);
    expect(buildMonthlyPerformance(rows, 'zh')).toEqual(buildMonthlyPerformance(rows, 'en'));
  });

  it('returns only real months (current) with pnl equal to net P&L', () => {
    const perf = buildMonthlyPerformance(trades, 'en');
    expect(perf).toHaveLength(1); // 不再合成歷史假月份
    expect(perf[0].label).toBe('Jul');
    expect(perf[0].pnl).toBe(250); // 100 - 50 + 200
  });

  it('只有前一年的資料也保留年份與月份識別碼', () => {
    const past = [makeTrade({ date: '2025-07-01', pnl: -1.05 })];
    expect(buildMonthlyPerformance(past, 'zh')).toEqual([
      { month: '2025-07', label: '2025-07', pnl: -1.05, count: 1 },
    ]);
  });
});
