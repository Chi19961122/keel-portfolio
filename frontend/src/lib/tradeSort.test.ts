import { describe, expect, it } from 'vitest';
import { makeTrade } from '@/test/factories';
import { nextSort, searchTrades, sortTrades } from './tradeSort';

const trades = [
  makeTrade({ id: 'a', sym: 'TSLA', date: '2026-07-03', pnl: -50, tags: ['reversal'] }),
  makeTrade({ id: 'b', sym: 'AAPL', date: '2026-07-01', pnl: 100, tags: ['breakout'] }),
  makeTrade({ id: 'c', sym: 'NVDA', date: '2026-07-02', pnl: 200, tags: ['trend', 'news'] }),
];

describe('sortTrades', () => {
  it('sorts numerically by pnl in both directions', () => {
    expect(sortTrades(trades, { key: 'pnl', dir: 'asc' }).map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(sortTrades(trades, { key: 'pnl', dir: 'desc' }).map((t) => t.id)).toEqual(['c', 'b', 'a']);
  });

  it('sorts alphabetically by symbol', () => {
    expect(sortTrades(trades, { key: 'sym', dir: 'asc' }).map((t) => t.sym)).toEqual(['AAPL', 'NVDA', 'TSLA']);
  });

  it('sorts by R（2026-07 改版：現算 pnl ÷ averageLoss，R 已不是 Trade 的欄位）', () => {
    // averageLoss=50：R 分別為 -1（a）、2（b）、4（c），與 pnl 同序（正比例轉換）。
    expect(sortTrades(trades, { key: 'r', dir: 'asc' }, 50).map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(sortTrades(trades, { key: 'r', dir: 'desc' }, 50).map((t) => t.id)).toEqual(['c', 'b', 'a']);
  });

  it('R 倍數為零或相差不到 0.01 仍然有正確順序', () => {
    const close = [50, 0, -0.01, 49.99, 0.01].map((pnl) => makeTrade({ pnl }));
    expect(sortTrades(close, { key: 'r', dir: 'asc' }, 100).map((t) => t.pnl)).toEqual([-0.01, 0, 0.01, 49.99, 50]);
  });

  it('averageLoss 為 null 時依 R 排序不拋錯（全部視為 0，順序不具意義但不崩潰）', () => {
    expect(() => sortTrades(trades, { key: 'r', dir: 'asc' }, null)).not.toThrow();
  });

  it('returns original order when sort is null and does not mutate', () => {
    const result = sortTrades(trades, null);
    expect(result.map((t) => t.id)).toEqual(['a', 'b', 'c']);
    sortTrades(trades, { key: 'date', dir: 'desc' });
    expect(trades[0].id).toBe('a'); // 原陣列未被改動
  });
});

describe('nextSort', () => {
  it('starts ascending on a new column and toggles on the same column', () => {
    expect(nextSort(null, 'pnl')).toEqual({ key: 'pnl', dir: 'asc' });
    expect(nextSort({ key: 'pnl', dir: 'asc' }, 'pnl')).toEqual({ key: 'pnl', dir: 'desc' });
    expect(nextSort({ key: 'pnl', dir: 'desc' }, 'sym')).toEqual({ key: 'sym', dir: 'asc' });
  });
});

describe('searchTrades', () => {
  it('精確商品忽略大小寫及兩端空白，與關鍵字交集，排除微型、月份碼及同名標籤', () => {
    const cases = ['NQ', 'mnq', 'NQU6', ' nq ', 'ES'].map((sym, index) =>
      makeTrade({ id: String(index), sym, tags: index === 3 ? ['breakout'] : ['NQ'] }));
    expect(searchTrades(cases, 'nq')).toHaveLength(5);
    expect(searchTrades(cases, '', ' nq ').map((tr) => tr.id)).toEqual(['0', '3']);
    expect(searchTrades(cases, 'breakout', 'NQ').map((tr) => tr.id)).toEqual(['3']);
    expect(searchTrades(cases, '', 'MES')).toHaveLength(0);
  });
  it('matches symbol and tags case-insensitively', () => {
    expect(searchTrades(trades, 'aapl').map((t) => t.id)).toEqual(['b']);
    expect(searchTrades(trades, 'NEWS').map((t) => t.id)).toEqual(['c']);
    expect(searchTrades(trades, '')).toHaveLength(3);
    expect(searchTrades(trades, 'zzz')).toHaveLength(0);
  });
});
