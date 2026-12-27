import { describe, it, expect } from 'vitest';
import { buildDayView, shiftISODate } from './dayPage';
import type { JournalSummary } from './behavior';
import type { DailySummaryListItem } from './dailySummary';
import { makeTrade } from '@/test/factories';

const journal = (o: Partial<JournalSummary>): JournalSummary => ({
  tradeId: 'a1#0',
  accountId: 'a1',
  symbol: 'MNQ',
  date: '2026-10-20',
  emotions: [],
  mistakes: [],
  noteSnippet: null,
  ...o,
});

const daily = (o: Partial<DailySummaryListItem>): DailySummaryListItem => ({
  entryDate: '2026-10-20',
  mood: null,
  noteSnippet: null,
  ...o,
});

describe('buildDayView', () => {
  it('有交易、完全沒寫筆記：仍有績效統計與交易清單，daily 為 null、單筆卡為空', () => {
    const trades = [
      makeTrade({ date: '2026-10-20', pnl: 100 }),
      makeTrade({ date: '2026-10-20', sym: 'YM', pnl: -40 }),
      makeTrade({ date: '2026-10-21', pnl: 999 }),
    ];
    const v = buildDayView({ date: '2026-10-20', trades, journals: [], dailies: [] });
    expect(v.stats).toEqual({ trades: 2, winRate: 50, pnl: 60 });
    expect(v.trades).toHaveLength(2);
    expect(v.daily).toBeNull();
    expect(v.tradeItems).toEqual([]);
  });

  it('沒有交易、只有每日總結：stats.trades = 0，daily 仍帶出來', () => {
    const v = buildDayView({
      date: '2026-10-20',
      trades: [],
      journals: [],
      dailies: [daily({ mood: 'Calm', noteSnippet: '盤整日' })],
    });
    expect(v.stats).toEqual({ trades: 0, winRate: 0, pnl: 0 });
    expect(v.trades).toEqual([]);
    expect(v.daily).toMatchObject({ mood: 'Calm', snippet: '盤整日' });
  });

  it('只帶出該日的筆記：其他日的總結與單筆筆記不混入', () => {
    const trades = [
      makeTrade({ id: 't20', accountId: 'a1', sym: 'MNQ', date: '2026-10-20', pnl: 30 }),
      makeTrade({ id: 't21', accountId: 'a1', sym: 'MNQ', date: '2026-10-21', pnl: 50 }),
    ];
    const v = buildDayView({
      date: '2026-10-20',
      trades,
      journals: [
        journal({ tradeId: 't20', date: '2026-10-20', noteSnippet: '今天' }),
        journal({ tradeId: 't21', date: '2026-10-21', noteSnippet: '明天' }),
      ],
      dailies: [daily({ entryDate: '2026-10-21', noteSnippet: '明天總結' })],
    });
    expect(v.tradeItems).toHaveLength(1);
    expect(v.tradeItems[0]).toMatchObject({ sym: 'MNQ', snippet: '今天', pnl: 30 });
    expect(v.daily).toBeNull();
  });

  it('帳戶篩選：被篩掉帳戶的單筆筆記不出現（孤兒筆記略過），每日總結不受影響', () => {
    const trades = [makeTrade({ accountId: 'a1', sym: 'MNQ', date: '2026-10-20' })];
    const v = buildDayView({
      date: '2026-10-20',
      trades,
      journals: [journal({ tradeId: 'other-acct-trade', accountId: 'a2', noteSnippet: '別的帳戶' })],
      dailies: [daily({ noteSnippet: '總結' })],
    });
    expect(v.tradeItems).toEqual([]);
    expect(v.daily).toMatchObject({ snippet: '總結' });
  });

  it('同日同商品兩筆交易各寫筆記：當日頁有兩張卡，各自帶自己的損益', () => {
    const trades = [
      makeTrade({ id: 'x1', sym: 'MNQ', date: '2026-10-20', pnl: 30 }),
      makeTrade({ id: 'x2', sym: 'MNQ', date: '2026-10-20', pnl: -10 }),
    ];
    const v = buildDayView({
      date: '2026-10-20',
      trades,
      journals: [journal({ tradeId: 'x1', noteSnippet: 'A' }), journal({ tradeId: 'x2', noteSnippet: 'B' })],
      dailies: [],
    });
    expect(v.tradeItems.map((i) => [i.snippet, i.pnl])).toEqual([['A', 30], ['B', -10]]);
  });

  it('weekday 以日期本身推算（2026-10-24 為週六）', () => {
    expect(buildDayView({ date: '2026-10-24', trades: [], journals: [], dailies: [] }).weekday).toBe(6);
  });
});

describe('shiftISODate', () => {
  it('跨月、跨年、閏日', () => {
    expect(shiftISODate('2026-10-31', 1)).toBe('2026-11-01');
    expect(shiftISODate('2026-01-01', -1)).toBe('2025-12-31');
    expect(shiftISODate('2028-02-28', 1)).toBe('2028-02-29');
  });
});
