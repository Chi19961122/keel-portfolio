import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeTrade } from '@/test/factories';
import {
  buildCalendar,
  monthCurve,
  buildEquityData,
  buildRadarAxes,
  tradesInRange,
  computeKpis,
  computeMaxDrawdown,
  equityTickIndices,
  equitySeries,
  equityMoneyTicks,
  sampleEquity,
  type EquityPoint,
} from './metrics';
import { fmtMoney } from './format';
import { setTodayForTesting } from './today';

// 注入固定「今天」（2026-07-04）讓測試具確定性。
beforeAll(() => setTodayForTesting(new Date(2026, 6, 4)));
afterAll(() => setTodayForTesting(null));

it('權益極值保留第一次達到的交易編號，分位相近與跨年不混用', () => {
  const sameDay = [1.01, 0.01, -1.12, 0.1, 1.02, -1.12].map(pnl => makeTrade({ date: '2026-07-04', pnl }));
  const curve = equitySeries(sameDay, 'zh');
  expect(curve.highIndex).toBe(2);
  expect(curve.lowIndex).toBe(3);
  expect(curve.points[curve.highIndex].value).toBe(1.02);
  expect(curve.points[curve.lowIndex].value).toBe(-0.1);
  expect(curve.points[1].label).toBe('07/04');
  const multi = equitySeries([sameDay[0], makeTrade({ date: '2027-07-04', pnl: 0 })], 'zh');
  expect(multi.points[2].label).toBe('2027-07-04');
  expect(multi.lowIndex).toBe(0);
  expect(equitySeries([], 'en')).toMatchObject({ lowIndex: 0, highIndex: 0 });
});

const trades = [
  makeTrade({ date: '2026-07-01', pnl: 100 }),
  makeTrade({ date: '2026-07-02', pnl: -50 }),
  makeTrade({ date: '2026-07-03', pnl: 200 }),
];

// Balance = 選取帳戶 planSize 加總 + netPnl；沿用單一 10000 方案帳戶模擬舊測試基準。
const accounts = [{ planSize: 10000 }];

describe('computeKpis', () => {
  it('computes core KPIs from trades', () => {
    const kpis = computeKpis(trades, accounts);
    expect(kpis.netPnl).toBe(250);
    expect(kpis.tradesCount).toBe(3);
    expect(kpis.winsCount).toBe(2);
    expect(kpis.winRate).toBeCloseTo(66.67, 1);
    expect(kpis.profitFactor).toBe(6); // 300 / 50
    expect(kpis.avgWin).toBe(150);
    expect(kpis.avgLoss).toBe(50);
    expect(kpis.avgWL).toBe(3);
    expect(kpis.balance).toBe(10250);
  });

  it('avgLoss／avgWL 在零虧損交易時為 null，不是 0（不得除以 0 或 fallback 成任何數字）', () => {
    const allWins = [
      makeTrade({ date: '2026-07-01', pnl: 100 }),
      makeTrade({ date: '2026-07-02', pnl: 50 }),
    ];
    const kpis = computeKpis(allWins, accounts);
    expect(kpis.avgLoss).toBeNull();
    expect(kpis.avgWL).toBeNull();
    // 期望值不因分母是 null 而變成 NaN——沒有虧損時純粹是勝率×平均獲利。
    expect(kpis.expectancy).toBe(75); // 1.0 × 75（avgWin）− 0 × 0
  });

  it('sums planSize across multiple selected accounts', () => {
    const kpis = computeKpis(trades, [{ planSize: 50000 }, { planSize: 100000 }]);
    expect(kpis.balance).toBe(150000 + 250); // 兩帳戶 planSize 加總 + netPnl
  });

  it('treats missing planSize as 0', () => {
    const kpis = computeKpis(trades, [{ planSize: null }]);
    expect(kpis.balance).toBe(250);
  });

  it('handles empty trades without throwing', () => {
    const kpis = computeKpis([], accounts);
    expect(kpis.tradesCount).toBe(0);
    expect(kpis.netPnl).toBe(0);
    expect(kpis.balance).toBe(10000);
    expect(kpis.expectancy).toBe(0);
    expect(kpis.currentStreak).toBe(0);
    expect(kpis.bestDay).toBeNull();
    expect(kpis.worstDay).toBeNull();
  });

  it('computes expectancy, streaks, and best/worst day', () => {
    // 順序（依日期）：+100、-50、+200 → 目前連勝 1、最長連勝 1、最長連敗 1
    const kpis = computeKpis(trades, accounts);
    // 期望值 = 2/3×150 − 1/3×50 = 83.33
    expect(kpis.expectancy).toBeCloseTo(83.33, 1);
    expect(kpis.currentStreak).toBe(1);
    expect(kpis.maxWinStreak).toBe(1);
    expect(kpis.maxLossStreak).toBe(1);
    expect(kpis.bestDay).toEqual({ date: '2026-07-03', pnl: 200 });
    expect(kpis.worstDay).toEqual({ date: '2026-07-02', pnl: -50 });
  });

  it('tracks streaks across dates in chronological order', () => {
    const seq = [
      makeTrade({ date: '2026-07-05', pnl: -10 }), // 亂序輸入：排序後為 1,2,3,4,5
      makeTrade({ date: '2026-07-01', pnl: 10 }),
      makeTrade({ date: '2026-07-02', pnl: 20 }),
      makeTrade({ date: '2026-07-03', pnl: 30 }),
      makeTrade({ date: '2026-07-04', pnl: -5 }),
    ];
    const kpis = computeKpis(seq, accounts);
    expect(kpis.maxWinStreak).toBe(3); // 7/1–7/3
    expect(kpis.maxLossStreak).toBe(2); // 7/4–7/5
    expect(kpis.currentStreak).toBe(-2); // 目前連敗 2
  });
});

describe('computeMaxDrawdown', () => {
  it('returns the peak-to-trough drawdown (negative)', () => {
    // 累積：+100（peak 100）、50（dd -50）、250
    expect(computeMaxDrawdown(trades)).toBe(-50);
  });

  it('is 0 when equity only rises', () => {
    expect(computeMaxDrawdown([makeTrade({ date: '2026-07-01', pnl: 10 }), makeTrade({ date: '2026-07-02', pnl: 20 })])).toBe(0);
  });
});

describe('buildEquityData', () => {
  it('跨年時顯示年份，每個點保留平倉順序和原始交易', () => {
    const one = makeTrade({ id: '3', date: '2025-07-01', pnl: -15.25 });
    const two = makeTrade({ id: '2', date: '2026-07-01', pnl: 20 });
    const { points } = buildEquityData([two, one], 'all', 'en');
    expect(points[0]).toMatchObject({ i: 0, trade: null, value: 0 });
    expect(points[1]).toMatchObject({ i: 1, trade: one, value: -15.25 });
    expect(points[2]).toMatchObject({ i: 2, trade: two, value: 4.75 });
    expect(points[1].label).toContain('2025');
    expect(points[1].label).not.toEqual(points[2].label);
  });

  it('十五萬筆交易不展開成函式參數，極值與期末值都用全部交易', () => {
    const data = Array(150_000).fill(makeTrade({ pnl: 0.01 }));
    data[100_000] = makeTrade({ pnl: -1300 });
    const result = buildEquityData(data, 'all', 'zh');
    expect(result.points).toHaveLength(150_001);
    expect(result.high).toBe(1000);
    expect(result.low).toBe(-300);
    expect(result.current).toBe(199.99);
    const visible = sampleEquity(result.points);
    expect(visible.length).toBeLessThanOrEqual(1200);
    expect(visible.map((p) => p.value)).toEqual(expect.arrayContaining([0, 1000, -300, 199.99]));
  });

  it('繪圖取樣保留首尾和各段極值，完整逐筆序列不變', () => {
    const input = [1, -3, 6, -2, 10, -20, 9, 2, 0].map((pnl, i) => makeTrade({ id: String(i), pnl }));
    const { points } = buildEquityData(input, 'all', 'zh');
    expect(sampleEquity(points, 6).map((p) => p.i)).toEqual([0, 2, 3, 5, 6, 9]);
    expect(sampleEquity(points, 10)).toBe(points);
    expect(points).toHaveLength(10);
    expect(points[9].value).toBe(3);
  });

  it('builds a cumulative curve starting at 0 for the month range', () => {
    const { points, current, high, low } = buildEquityData(trades, 'month', 'en');
    expect(points[0].value).toBe(0);
    expect(points.map((p) => p.value)).toEqual([0, 100, 50, 250]);
    expect(current).toBe(250);
    expect(high).toBe(250);
    expect(low).toBe(0);
  });
});

describe('buildRadarAxes', () => {
  it('評分明細列出原始回撤到分位', () => {
    const axes = buildRadarAxes(computeKpis([makeTrade({ pnl: -650.75 })], []), 'zh');
    expect(axes.find((axis) => axis.label === 'Max DD')?.raw).toBe('-$650.75');
  });

  it('produces 6 axes with scores clamped to 0–100', () => {
    const axes = buildRadarAxes(computeKpis(trades, accounts), 'en');
    expect(axes.map((a) => a.label)).toEqual([
      'Win Rate',
      'Profit Factor',
      'Consistency',
      'Max DD',
      'Avg W/L',
      'Recovery',
    ]);
    for (const axis of axes) {
      expect(axis.score).toBeGreaterThanOrEqual(0);
      expect(axis.score).toBeLessThanOrEqual(100);
    }
  });

  it('Avg W/L 軸在零虧損時顯示「—」並排除評分', () => {
    const allWins = [makeTrade({ date: '2026-07-01', pnl: 100 })];
    const axes = buildRadarAxes(computeKpis(allWins, accounts), 'en');
    const avgWL = axes.find((a) => a.label === 'Avg W/L')!;
    expect(avgWL.raw).toBe('—');
    expect(avgWL.score).toBeNull();
  });
});

describe('buildCalendar', () => {
  it('整月由實際交易日加總，分位、持平、歷史交易和日期範圍可與總覽核對', () => {
    const input = [
      makeTrade({ date: '2026-06-30', pnl: -1000 }),
      makeTrade({ date: '2026-07-01', pnl: 0.23 }),
      makeTrade({ date: '2026-07-01', pnl: -0.23 }),
      makeTrade({ date: '2026-07-03', pnl: 0 }),
      makeTrade({ date: '2026-07-31', pnl: -0.01 }),
      makeTrade({ date: '2026-08-01', pnl: 800 }),
    ];
    const cal = buildCalendar(0, input);
    expect(cal.summary).toEqual({
      month: '2026-07', tradingDays: 3, tradesCount: 4, wins: 1, pnl: -0.01, hasLegacyPnl: true,
    });
    expect(cal.summary.pnl).toBe(computeKpis(tradesInRange(input, 'month:2026-07'), []).netPnl);
    expect(buildCalendar(-2, input).summary).toMatchObject({ tradingDays: 0, tradesCount: 0, pnl: 0, hasLegacyPnl: false });
  });

  it('builds July 2026 (Sunday-first, 5 weeks)', () => {
    const cal = buildCalendar(0, trades);
    expect(cal.year).toBe(2026);
    expect(cal.monthIdx).toBe(6);
    expect(cal.weeks).toHaveLength(5);
    expect(cal.cells).toHaveLength(35);
  });

  it('aggregates real trades by day for the current month', () => {
    const cal = buildCalendar(0, [
      makeTrade({ date: '2026-07-03', pnl: 100 }),
      makeTrade({ date: '2026-07-03', pnl: -30 }),
      makeTrade({ date: '2026-07-10', pnl: 50 }),
    ]);
    const day3 = cal.cells.find((c) => c.day === 3)!;
    expect(day3.hasData).toBe(true);
    expect(day3.pnl).toBe(70);
    expect(day3.tradesCount).toBe(2);
    expect(day3.wins).toBe(1);
    // 沒有交易的日子不應有資料
    const day4 = cal.cells.find((c) => c.day === 4)!;
    expect(day4.hasData).toBe(false);
    expect(day4.pnl).toBeNull();
  });

  it('aggregates each month independently (cross-month works)', () => {
    const mixed = [...trades, makeTrade({ date: '2026-06-15', pnl: 500 })];
    const june = buildCalendar(-1, mixed);
    expect(june.monthIdx).toBe(5); // June
    const june15 = june.cells.find((c) => c.day === 15)!;
    expect(june15.hasData).toBe(true);
    expect(june15.pnl).toBe(500);
    // 7 月的交易不出現在 6 月月曆
    expect(june.cells.filter((c) => c.hasData)).toHaveLength(1);
  });
});

describe('最大回撤明細', () => {
  it('計算保留分位，只在顯示時遠離 0 取整', () => {
    const dd = computeMaxDrawdown([makeTrade({ pnl: -283.5 })]);
    expect(dd).toBe(-283.5);
    expect(fmtMoney(dd)).toBe('-$284');
  });

  it('一分的回撤仍會影響復原分數', () => {
    const result = computeKpis([makeTrade({ id: '1', pnl: 0.05 }), makeTrade({ id: '2', pnl: -0.01 })], []);
    expect(result.maxDrawdown).toBe(-0.01);
    expect(fmtMoney(result.maxDrawdown)).toBe('-$0.01');
    expect(result.recovery).toBeCloseTo(80);
  });

  it('沿平倉順序取首次最深低點及其前最後一個同高點，保留中途獲利', () => {
    const [a, b, c, d, e, f, g, h] = [1, -1, 1, -0.8, 0.2, -0.55, 0.2, -0.2].map((pnl, i) =>
      makeTrade({ id: String(8 - i), date: '2026-07-0' + (i + 1), closedAt: null, pnl }));
    const result = computeKpis([h, g, f, e, d, c, b, a], []);
    expect(result.drawdown).toEqual({
      amount: -1.15, peak: 1, trough: -0.15, peakTrade: c, troughTrade: f, trades: [d, e, f],
    });
    expect(result.worstDay).toEqual({ date: b.date, pnl: -1 });
  });

  it('期初即虧損從零計，沒有下跌就沒有明細', () => {
    const loss = makeTrade({ pnl: -0.25 });
    expect(computeKpis([loss], []).drawdown).toEqual({
      amount: -0.25, peak: 0, trough: -0.25, peakTrade: null, troughTrade: loss, trades: [loss],
    });
    for (const input of [[], [makeTrade({ pnl: 0 })], [makeTrade({ pnl: 3 })]]) {
      expect(computeKpis(input, [])).toMatchObject({ maxDrawdown: 0, drawdown: null });
    }
  });

  it('中間插入獲利會讓最大回撤變小——這是算術本質，不是 bug', () => {
    // 走查回報「存入獲利後回撤從 -284 → -212 → -172 變小」並標為無法判定。
    // 一段連續虧損被中間的獲利切成兩段，最深的那段自然變淺。
    const loss2 = [
      makeTrade({ date: '2026-07-01', pnl: -100 }),
      makeTrade({ date: '2026-07-03', pnl: -100 }),
    ];
    expect(computeMaxDrawdown(loss2)).toBe(-200);
    expect(computeMaxDrawdown([...loss2, makeTrade({ date: '2026-07-02', pnl: 150 })])).toBe(-100);
    // 加在頭尾則不會變——證明關鍵是「插在中間把回撤切開」而不是「總額變大」。
    expect(computeMaxDrawdown([...loss2, makeTrade({ date: '2026-06-30', pnl: 150 })])).toBe(-200);
    expect(computeMaxDrawdown([...loss2, makeTrade({ date: '2026-07-09', pnl: 150 })])).toBe(-200);
  });
});

describe('equityMoneyTicks', () => {
  it('只有一分的波動時，不顯示重複刻度或低於一分的數字', () => {
    expect(equityMoneyTicks(0, 0.01)).toEqual([0, 0.01]);
    expect(equityMoneyTicks(-0.01, 0.02)).toEqual([-0.01, 0, 0.01, 0.02]);
    expect(equityMoneyTicks(0, 0)).toEqual([-1, 0, 1]);
  });

  it('高低點落在首尾刻度之間，零基準和間距固定', () => {
    expect(equityMoneyTicks(-650.75, 3189.75)).toEqual([-1000, 0, 1000, 2000, 3000, 4000]);
    expect(equityMoneyTicks(-0.29, 0.31)).toEqual([-0.4, -0.2, 0, 0.2, 0.4]);
  });
});

describe('equityTickIndices', () => {
  const pt = (date: string | null): EquityPoint => ({ label: date, value: 0, date, trade: null, i: 0 });

  it('跨日平倉使相同交易日穿插時仍只放一個刻度', () => {
    expect(equityTickIndices([pt(null), pt('2026-07-01'), pt('2026-07-02'), pt('2026-07-01')])).toEqual([1, 2]);
  });

  it('同一天的多筆交易只產生一個刻度（走查回報：X 軸五個刻度全是 Jul 28）', () => {
    const points = [pt(null), pt('2026-07-28'), pt('2026-07-28'), pt('2026-07-28'), pt('2026-07-28')];
    expect(equityTickIndices(points)).toEqual([1]);
  });

  it('每個日期取該日的第一個點', () => {
    const points = [pt(null), pt('2026-07-27'), pt('2026-07-27'), pt('2026-07-28'), pt('2026-07-29')];
    expect(equityTickIndices(points)).toEqual([1, 3, 4]);
  });

  it('起始基準點（date 為 null）不算刻度', () => {
    expect(equityTickIndices([pt(null)])).toEqual([]);
  });

  it('日期數超過上限時等距抽稀，首尾一定入選', () => {
    const points = [pt(null), ...Array.from({ length: 20 }, (_, i) => pt(`2026-07-${String(i + 1).padStart(2, '0')}`))];
    const ticks = equityTickIndices(points, 6);
    expect(ticks).toHaveLength(6);
    expect(ticks[0]).toBe(1);
    expect(ticks[ticks.length - 1]).toBe(20);
  });

  it('刻度不重複（抽稀時相鄰取樣可能落在同一索引，重複會讓刻度疊字）', () => {
    const points = [pt(null), ...Array.from({ length: 7 }, (_, i) => pt(`2026-07-0${i + 1}`))];
    const ticks = equityTickIndices(points, 6);
    expect(new Set(ticks).size).toBe(ticks.length);
  });

  it('刻度遞增（軸上日期必須由左至右）', () => {
    const points = [pt(null), ...Array.from({ length: 13 }, (_, i) => pt(`2026-07-${String(i + 1).padStart(2, '0')}`))];
    const ticks = equityTickIndices(points, 6);
    expect([...ticks].sort((a, b) => a - b)).toEqual(ticks);
  });
});

describe('回撤、連勝敗與權益曲線共用平倉順序', () => {
  const trade = (id: string, pnl: number, closedAt?: string, date = '2026-07-03') =>
    makeTrade({ id, date, closedAt, pnl, pnlSource: 'provided' });
  const expectSequence = (rows: ReturnType<typeof makeTrade>[], estimated: boolean) => {
    const original = [...rows];
    for (const sample of [rows, [...rows].reverse(), [rows[1], rows[2], rows[0]]]) {
      expect(computeMaxDrawdown(sample)).toBe(-150);
      expect(computeKpis(sample, accounts)).toMatchObject({
        netPnl: -50, maxDrawdown: -150, maxLossStreak: 1, maxWinStreak: 1, currentStreak: -1, orderEstimated: estimated,
      });
      for (const range of ['all', 'month'] as const) {
        expect(buildEquityData(sample, range, 'zh').points.map((p) => p.value)).toEqual([0, -150, 50, -50]);
      }
    }
    expect(rows).toEqual(original);
  };

  it('依時區換算後的真實時刻，包含隔日才平倉的交易', () => {
    expectSequence([
      trade('3', -100, '2026-07-04T02:30:00+08:00', '2026-07-02'),
      trade('2', -150, '2026-07-03T09:00:00+08:00'),
      trade('1', 200, '2026-07-03T02:00:00Z'),
    ], false);
  });

  it('無時間與相同時刻依數字 ID 排序，標示為估算', () => {
    for (const timestamp of [undefined, '2026-07-03T02:00:00Z']) {
      expectSequence([trade('10', -100, timestamp), trade('2', 200, timestamp), trade('1', -150, timestamp)], true);
    }
  });

  it('混有缺失時間，推定為交易日 UTC 日末，仍保留其餘交易的正確順序', () => {
    expectSequence([trade('1', -100), trade('2', -150, '2026-07-03T09:00:00Z'), trade('3', 200, '2026-07-03T10:00:00Z')], true);
  });

  it('平倉時間的小數秒有別時，不應當作同一時刻', () => {
    expectSequence([trade('1', -100, '2026-07-03T02:00:00.000003Z'), trade('2', -150, '2026-07-03T02:00:00.000001Z'),
      trade('3', 200, '2026-07-03T02:00:00.000002Z')], false);
  });

  it('舊帳載值混用於統計時不重新扣費，顯示來源不明筆數', () => {
    const rows = [trade('1', 35), makeTrade({ id: '2', pnl: 40, charges: 5 }), makeTrade({ id: '3', pnl: 9, pnlSource: 'legacy' })];
    expect(computeKpis(rows, [])).toMatchObject({ netPnl: 84, legacyPnlCount: 2 });
  });
});

describe('總覽期間以完整月份、季和年為界，不納入下個期間的交易', () => {
  const input = ['2025-12-10', '2026-06-25', '2026-06-30', '2026-07-01', '2026-08-01', '2026-10-01', '2027-01-01']
    .map((date, i) => makeTrade({ date, id: String(i), pnl: 1 }));
  it('只計顯示的期間，指定月份跳轉後曲線和總額相符', () => {
    expect(tradesInRange(input, 'month')).toHaveLength(1);
    expect(tradesInRange(input, 'quarter')).toHaveLength(2);
    expect(tradesInRange(input, 'year')).toHaveLength(5);
    expect(tradesInRange(input, 'month:2026-06')).toEqual(input.slice(1, 3));
    expect(buildEquityData(input, 'month:2026-06', 'en').current).toBe(2);
    expect(buildEquityData(input, 'month:2025-12', 'zh').current).toBe(1);
    expect(tradesInRange(input, 'all')).toBe(input);
  });
});

describe('monthCurve', () => {
  it('逐日加總分位，保留休市日與月末，勝率的分母包含持平交易', () => {
    const month = buildCalendar(0, [
      makeTrade({ date: '2026-07-31', pnl: -0.05 }),
      makeTrade({ date: '2026-07-01', pnl: 0.1 }),
      makeTrade({ date: '2026-07-01', pnl: 0.2 }),
      makeTrade({ date: '2026-07-04', pnl: 0 }),
      makeTrade({ date: '2026-08-01', pnl: 550 }),
    ]);
    const { points, winRate } = monthCurve(month);
    expect(points).toHaveLength(31);
    expect(points[0]).toEqual({ day: 1, value: 0.3 });
    expect(points[1]).toEqual({ day: 2, value: 0.3 });
    expect(points[30]).toEqual({ day: 31, value: 0.25 });
    expect(points[30].value).toBe(month.summary.pnl);
    expect(winRate).toBe(50);
  });

  it('月勝率保留精度，讓總覽與月曆以相同規則顯示小數', () => {
    const month = buildCalendar(0, [10, -5, 0].map(pnl => makeTrade({ date: '2026-07-03', pnl })));
    expect(monthCurve(month).winRate).toBeCloseTo(100 / 3);
  });

  it('無交易沒有勝率，閏月排除跨月補格', () => {
    const { points, winRate } = monthCurve(buildCalendar(-29, []));
    expect(points).toHaveLength(29);
    expect(points[28]).toEqual({ day: 29, value: 0 });
    expect(winRate).toBeNull();
  });
});
