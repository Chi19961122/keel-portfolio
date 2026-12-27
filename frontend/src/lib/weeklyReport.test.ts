import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeTrade } from '@/test/factories';
import type { JournalSummary } from './behavior';
import { buildReviewDays, buildWeeklyReport, latestWeekOffset, weekOffsetForDate, weekRange, weeklyReportMarkdown } from './weeklyReport';
import { setTodayForTesting } from './today';

// 固定「今天」= 2026-07-04（週六）：本週一 = 6/29、上週 = 6/22–6/28。
beforeAll(() => setTodayForTesting(new Date(2026, 6, 4)));
afterAll(() => setTodayForTesting(null));

describe('weekRange', () => {
  it('已選週以週一的日期為準，跨年或換週回來也落在原週', () => {
    for (const monday of ['2026-06-29', '2026-06-22', '2025-12-29', '2024-02-26']) {
      expect(weekRange(weekOffsetForDate(monday)).from).toBe(monday);
    }
    expect(weekOffsetForDate('2026-06-28')).toBe(-1);
    expect(weekOffsetForDate('2026-07-05')).toBe(0);
  });

  it('computes Monday–Sunday for this week and last week', () => {
    expect(weekRange(0)).toEqual({ from: '2026-06-29', to: '2026-07-05' });
    expect(weekRange(-1)).toEqual({ from: '2026-06-22', to: '2026-06-28' });
  });
});

it('最近有交易週跨年、日界、週日及未來交易', () => {
  expect(latestWeekOffset([])).toBeNull();
  expect(latestWeekOffset([makeTrade({ date: '2026-07-08' })])).toBeNull();
  expect(latestWeekOffset([makeTrade({ date: '2026-07-02' })])).toBe(0);
  expect(latestWeekOffset(['2026-06-28', '2026-06-15', '2026-07-05'].map((date) => makeTrade({ date })))).toBe(-1);
  const last = latestWeekOffset([makeTrade({ date: '2025-12-31' })]);
  expect(weekRange(last!)).toEqual({ from: '2025-12-29', to: '2026-01-04' });
});

describe('buildReviewDays', () => {
  it('週一至週日跨年，日合計與週報分位一致，沒有交易的格子與持平不同', () => {
    const range = { from: '2025-12-29', to: '2026-01-04' };
    const trades = [
      makeTrade({ date: '2025-12-28', pnl: 9900 }),
      makeTrade({ date: range.from, pnl: 10.01 }),
      makeTrade({ date: range.from, pnl: 0.02 }),
      makeTrade({ date: '2025-12-31', pnl: -0.05 }),
      makeTrade({ date: '2025-12-31', pnl: 0.05 }),
      makeTrade({ date: range.to, pnl: -3.56 }),
      makeTrade({ date: '2026-01-05', pnl: 100 }),
    ];
    const days = buildReviewDays(trades, range.from);
    expect(days).toHaveLength(7);
    expect(days[0]).toEqual({ date: range.from, count: 2, amount: 10.03 });
    expect(days[2]).toEqual({ date: '2025-12-31', count: 2, amount: 0 });
    expect(days[3]).toEqual({ date: '2026-01-01', count: 0, amount: null });
    expect(days[6]).toEqual({ date: range.to, count: 1, amount: -3.56 });
    const week = buildWeeklyReport(trades, [], range);
    expect(days.reduce((sum, day) => sum + Math.round((day.amount ?? 0) * 100), 0)).toBe(Math.round(week.netPnl * 100));
  });

  it('空週仍保留跨月的七個日期，含閏年二月', () => {
    expect(buildReviewDays([], '2024-02-26').map((day) => day.date)).toEqual([
      '2024-02-26', '2024-02-27', '2024-02-28', '2024-02-29', '2024-03-01', '2024-03-02', '2024-03-03',
    ]);
  });
});

describe('buildWeeklyReport', () => {
  const range = { from: '2026-06-29', to: '2026-07-05' };
  const trades = [
    makeTrade({ id: 'AAPL', sym: 'AAPL', date: '2026-06-30', pnl: 200 }),
    makeTrade({ id: 'TSLA', sym: 'TSLA', date: '2026-07-02', pnl: -120 }),
    makeTrade({ id: 'NVDA', sym: 'NVDA', date: '2026-07-03', pnl: 50 }),
    makeTrade({ id: 'SPY', sym: 'SPY', date: '2026-07-08', pnl: 999 }), // 下週 → 排除
  ];
  const journals: JournalSummary[] = [
    {
      tradeId: 'AAPL', accountId: 'a1', symbol: 'AAPL', date: '2026-06-30',
      emotions: ['FOMO', 'Calm'],
      mistakes: [{ label: 'Chased entry', checked: true }, { label: 'No plan', checked: false }],
    },
    {
      tradeId: 'TSLA', accountId: 'a1', symbol: 'TSLA', date: '2026-07-02',
      emotions: ['FOMO'],
      mistakes: [{ label: 'Chased entry', checked: true }],
    },
    { tradeId: 'SPY', accountId: 'a1', symbol: 'SPY', date: '2026-07-08', emotions: ['Greedy'], mistakes: [] }, // 下週 → 排除
  ];
  it('依日期與交易編號補齊本週筆記，跨戶、重複與下週摘要不影響進度', () => {
    const sameDay = makeTrade({ ...trades[0], id: '002' });
    const selected = [trades[1], trades[0], trades[3], sameDay];
    const stale = { ...journals[0], accountId: 'different' };
    const otherWeek = journals[2];
    const start = buildWeeklyReport(selected, [stale, otherWeek], range);
    expect(start.journalTarget).toBe(sameDay);
    expect(start.behavior.journalCount).toBe(0);
    const one = { ...journals[0], tradeId: sameDay.id };
    const partial = buildWeeklyReport(selected, [one, one, stale, otherWeek], range);
    expect(partial.journalTarget).toBe(trades[0]);
    expect(partial.behavior.journalCount).toBe(1);
    expect(partial.behavior.emotionCount).toBe(1);
    expect(buildWeeklyReport([...selected].reverse(), [one, journals[1]], range).journalTarget).toBe(trades[0]);
    const done = buildWeeklyReport(selected, [one, ...journals], range);
    expect(done.behavior.journalCount).toBe(3);
    expect(done.journalTarget).toBe(trades[1]);
    expect(buildWeeklyReport([], journals, range).journalTarget).toBeNull();
  });

  it('aggregates trades and journals within the week', () => {
    const report = buildWeeklyReport(trades, journals, range);
    expect(report.tradesCount).toBe(3);
    expect(report.netPnl).toBe(130); // 200 - 120 + 50
    expect(report.winRate).toBe(67); // 2/3
    expect(report.bestTrade?.sym).toBe('AAPL');
    expect(report.worstTrade?.sym).toBe('TSLA');
    expect(report.mistakes).toEqual([{ label: 'Chased entry', count: 2 }]); // 未勾選不計
    expect(report.emotions).toEqual([
      { emotion: 'FOMO', count: 2 },
      { emotion: 'Calm', count: 1 },
    ]);
  });

  it('同一天、同商品的兩戶與下一週交易依編號隔離，週報與複製文字只計入已選交易', () => {
    const a = makeTrade({ id: 'a', accountId: 'a1', sym: 'NQ', date: range.from, pnl: 20 });
    const b = makeTrade({ ...a, id: 'b', accountId: 'a2', pnl: -80 });
    const c = makeTrade({ ...b, id: 'c', date: '2026-07-06', pnl: -100 });
    const other: JournalSummary = {
      tradeId: b.id, accountId: b.accountId, date: b.date, symbol: b.sym,
      emotions: ['FOMO'], mistakes: [{ label: 'B-only', checked: true }],
    };
    const all = [other, { ...other, tradeId: c.id, date: c.date, emotions: ['Next week'] }];
    const first = buildWeeklyReport([a], all, range);
    expect(buildWeeklyReport([a, c], all, range).accountIds).toEqual(['a1']);
    expect(buildWeeklyReport([a, b, c], all, range).accountIds).toEqual(['a1', 'a2']);
    expect(first.mistakes).toEqual([]);
    expect(first.emotions).toEqual([]);
    expect(first.behavior.journalCount).toBe(0);
    expect(weeklyReportMarkdown(first, 'zh')).not.toMatch(/B-only|FOMO|Next week/);
    for (const selected of [[b, c], [a, b, c]]) {
      const report = buildWeeklyReport(selected, all, range);
      expect(report.mistakes).toEqual([{ label: 'B-only', count: 1 }]);
      expect(report.emotions).toEqual([{ emotion: 'FOMO', count: 1 }]);
      expect(report.behavior.journalCount).toBe(1);
      expect(report.behavior.emotions[0].avgPnl).toBe(-80);
      expect(report.behavior.mistakes[0].totalPnl).toBe(-80);
      const md = weeklyReportMarkdown(report, 'en');
      expect(md).toContain('B-only ×1');
      expect(md).toContain('FOMO ×1');
      expect(md).not.toContain('Next week');
    }
  });

  it('handles an empty week without throwing', () => {
    const report = buildWeeklyReport([], [], range);
    expect(report.tradesCount).toBe(0);
    expect(report.winRate).toBe(0);
    expect(report.bestTrade).toBeNull();
  });
});

describe('weeklyReportMarkdown', () => {
  it('週報只依該週資料判定是否含來源不明的帳載值，避免把舊金額當成已扣費淨額', () => {
    const trades = [
      makeTrade({ date: '2026-06-30', pnl: 30, charges: 2, pnlSource: 'legacy' }),
      makeTrade({ date: '2026-07-01', pnl: 50, charges: 3, pnlSource: 'provided' }),
    ];
    const report = buildWeeklyReport(trades, [], weekRange(0));
    expect(weeklyReportMarkdown(report, 'en')).toContain('Recorded P&L: +$80');
    expect(weeklyReportMarkdown(report, 'zh')).toContain('帳載損益: +$80');
    const known = buildWeeklyReport(trades, [], { from: '2026-07-01', to: '2026-07-05' });
    expect(weeklyReportMarkdown(known, 'zh')).toContain('淨損益: +$50');
  });

  it('複製保留實際到分的損益及有筆記的交易數，不四捨五入成整元', () => {
    const report = buildWeeklyReport([makeTrade({ pnl: -10.50 })], [], weekRange(0));
    expect(weeklyReportMarkdown(report, 'en')).toContain('-$10.5');
    expect(weeklyReportMarkdown(report, 'zh')).toContain('交易筆記: 0 / 1');
  });

  it('renders key lines in Markdown', () => {
    const range = { from: '2026-06-29', to: '2026-07-05' };
    const report = buildWeeklyReport(
      [makeTrade({ id: 'AAPL', sym: 'AAPL', date: '2026-06-30', pnl: 200, pnlSource: 'calculated' })],
      [],
      range,
    );
    const md = weeklyReportMarkdown(report, 'en');
    expect(md).toContain('# Weekly Review 2026-06-29 – 2026-07-05');
    expect(md).toContain('Trades: 1 | Net P&L: +$200 | Win rate: 100%');
    expect(md).toContain('Best trade: AAPL +$200 (2026-06-30)');
  });
});
