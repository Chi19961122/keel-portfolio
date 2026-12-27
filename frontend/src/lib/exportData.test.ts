import { describe, expect, it } from 'vitest';
import { makeTrade } from '@/test/factories';
import { buildSelectedCsv, readExportData } from './exportData';

const data = {
  formatVersion: 2,
  settings: { platforms: [{ id: 'p', accounts: [{ id: 'a' }, { id: 'b', archivedAt: '2026-01-01' }] }] },
  trades: [
    makeTrade({ id: 'a1', accountId: 'a', pnl: 6.02, notes: 'my trade' }),
    makeTrade({ id: 'b1', accountId: 'b', pnl: -3.01, notes: 'archived' }),
    makeTrade({ id: 'b2', accountId: 'b', pnl: -3.00 }),
  ],
  journals: [
    { tradeId: 'a1', accountId: 'a', notes: '<p>my journal</p>' },
    { tradeId: 'b1', accountId: 'b', notes: 'private' },
  ],
  dailySummaries: [],
  transactions: [],
  counts: { trades: 3, journals: 2, dailySummaries: 0, transactions: 0 },
};

describe('從完整匯出回應產出 CSV', () => {
  it('只列所選帳戶的交易與完整筆記，R 仍採所有帳戶歷史虧損平均到分', () => {
    const result = buildSelectedCsv(readExportData(data), ['a']);
    expect(result.count).toBe(1);
    expect(result.csv).toContain('my journal');
    expect(result.csv).toContain('my trade');
    expect(result.csv).toContain(',6.02,2.00,');
    expect(result.csv).not.toMatch(/private|archived/);
    expect(buildSelectedCsv(readExportData(data), ['a', 'b']).count).toBe(3);
  });

  it('區分沒有交易的合法帳戶和選取失效', () => {
    const backup = readExportData({ ...data, trades: [], journals: [], counts: { ...data.counts, trades: 0, journals: 0 } });
    expect(buildSelectedCsv(backup, ['a']).count).toBe(0);
    expect(() => buildSelectedCsv(backup, [])).toThrow();
    expect(() => buildSelectedCsv(backup, ['missing', 'b'])).toThrow();
  });

  it.each([
    { journals: undefined }, { dailySummaries: undefined }, { transactions: null }, { settings: {} },
    { counts: { ...data.counts, trades: 0 } }, { counts: { ...data.counts, journals: 5 } },
    { formatVersion: 1 }, { trades: [data.trades[0], ...data.trades.slice(0, 2)] },
    { journals: [data.journals[0], { tradeId: 'b1', accountId: 'a', notes: 'unrelated' }] },
    { journals: [data.journals[0], { tradeId: 'b1', accountId: 'b' }] },
  ])('資料缺欄、筆數或交易關聯不一致時中止下載（%#）', (patch) => {
    expect(() => readExportData({ ...data, ...patch })).toThrow();
  });
});
