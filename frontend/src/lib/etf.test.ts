import { describe, expect, it } from 'vitest';
import type { Trade } from '@/types/trade';
import { ETFS, etfName, etfSummary, holdingsByFund, monthlyPurchases, twd } from './etf';

function purchase(fields: Partial<Trade> = {}): Trade {
  return {
    id: 'a', accountId: 'demo', date: '2025-12-19', sym: '0050', side: 'Long', entry: 65, exit: 68.5,
    qty: 100, charges: 1, pnl: 349, holdingMinutes: null, closedAt: null, tags: ['dca'], ...fields,
  };
}

describe('ETF 持有部位', () => {
  it('說明頁的兩筆買進各收一次費用，以持有股數計算平均成本', () => {
    const lots = [purchase(), purchase({ id: 'b', entry: 60, pnl: 849 })];
    const total = etfSummary(lots);
    expect(total).toMatchObject({ cost: 12502, value: 13700, pnl: 1198, shares: 200, count: 2 });
    expect(total.returnPct).toBeCloseTo(9.58, 2);
    expect(holdingsByFund(lots)[0]).toMatchObject({ averageCost: 62.51, weight: 100, price: 68.5 });
  });

  it('以分加總，依市值分配權重，股數不同時採加權平均成本', () => {
    const small = purchase({ id: 'c', sym: '00878', qty: 3, entry: 22.11, exit: 22.1, pnl: -1.03 });
    const topUp = purchase({ id: 'd', entry: 60.01, qty: 3, pnl: 24.47 });
    const lots = [small, topUp, purchase()];
    const [largest, smallest] = holdingsByFund(lots);
    expect(largest.symbol).toBe('0050');
    expect(largest.averageCost).toBeCloseTo(6682.03 / 103, 8);
    expect(smallest).toMatchObject({ cost: 67.33, value: 66.3, pnl: -1.03 });
    expect(largest.weight + smallest.weight).toBeCloseTo(100, 8);
    expect(etfSummary(lots)).toMatchObject({ cost: 6749.36, value: 7121.8, pnl: 372.44 });
    expect(holdingsByFund(lots.slice().reverse())).toEqual([largest, smallest]);
  });

  it('月序列跨年且保留未投入的月份，空月份沒有報酬率', () => {
    const lots = [purchase({ id: 'b', date: '2026-02-02' }), purchase()];
    const series = monthlyPurchases(lots);
    expect(series.map(m => m.month)).toEqual(['2025-12', '2026-01', '2026-02']);
    expect(series[1]).toMatchObject({ cost: 0, count: 0, returnPct: null, lots: [] });
    expect(series[0].lots).toEqual([lots[1]]);
    expect(series.reduce((sum, m) => sum + m.cost, 0)).toBe(etfSummary(lots).cost);
    expect(monthlyPurchases([])).toEqual([]);
    expect(holdingsByFund([])).toEqual([]);
  });

  it('顯示台幣時保留負號，四捨五入後不顯示負零，代號保留前置零', () => {
    expect(twd(-1562.5)).toBe('-NT$1,563');
    expect(twd(-0.01)).toBe('NT$0');
    expect(twd(-0.01, 2)).toBe('-NT$0.01');
    expect(twd(68.5, 2)).toBe('NT$68.50');
    expect(ETFS).toHaveLength(6);
    expect(etfName('006208', 'zh')).toBe('富邦台50');
    expect(etfName('0050', 'en')).toBe('Yuanta Taiwan 50');
    expect(etfName('1234', 'en')).toBe('1234');
  });
});
