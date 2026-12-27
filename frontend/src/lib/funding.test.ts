import { describe, expect, it } from 'vitest';
import type { AccountTransaction } from '@/types/transaction';
import type { Platform } from '@/types/trade';
import { buildAccountLookup, computeFundingKpis, groupTransactions, parseTransactionAmount, filterTransactions, fundingMonths } from './funding';

const platforms: Platform[] = [
  {
    id: 'pf-apex',
    name: 'Apex Trader Funding',
    accounts: [{ id: 'ac-apex-50k', name: 'Apex 50K #1' }],
  },
  {
    id: 'pf-topstep',
    name: 'Topstep',
    accounts: [{ id: 'ac-topstep-50k', name: 'Topstep 50K Combine' }],
  },
];

const transactions: AccountTransaction[] = [
  { id: 't1', accountId: 'ac-apex-50k', type: 'eval_fee', amount: -159, occurredOn: '2026-02-10', note: null },
  { id: 't2', accountId: 'ac-apex-50k', type: 'payout', amount: 1200, occurredOn: '2026-04-05', note: null },
  { id: 't3', accountId: 'ac-topstep-50k', type: 'eval_fee', amount: -165, occurredOn: '2026-03-20', note: null },
  { id: 't4', accountId: 'ac-topstep-50k', type: 'reset_fee', amount: -80, occurredOn: '2026-04-01', note: null },
];

describe('帳本篩選', () => {
  const labels = new Map([['ac-apex-50k', 'Apex · 評估一號'], ['ac-topstep-50k', 'Topstep']]);
  const entries: AccountTransaction[] = [...transactions,
    { ...transactions[2], id: 't5', amount: -2.35, type: 'subscription_fee', occurredOn: '2025-04-05', note: 'First [Test]' },
    { ...transactions[2], id: 't6', amount: -67.52, type: 'activation_fee', occurredOn: '2026-04-30', note: 'First  [Test]' }];
  const match = (month = '', type: AccountTransaction['type'] | 'costs' | '' = '', query = '') =>
    filterTransactions(entries, { month, type, query }, labels);

  it('月份含年份，選擇的月份在刪除最後一筆與切帳戶後仍可清除', () => {
    expect(fundingMonths(entries, '')).toEqual(['2026-04', '2026-03', '2026-02', '2025-04']);
    expect(fundingMonths([], '2025-06')).toEqual(['2025-06']);
    expect(match('2026-04').map((x) => x.id)).toEqual(['t2', 't4', 't6']);
    expect(match('2025-04')).toHaveLength(1);
    expect(match('2024-04')).toEqual([]);
  });

  it('帳戶、備註、類別可交集，英文忽略大小寫，符號為字面值，空詞不更動原排序', () => {
    expect(match('', '', '   ')).toEqual(entries);
    expect(match('', 'costs')).toHaveLength(5);
    expect(match('', 'costs', '評估一號')).toEqual([entries[0]]);
    expect(match('2026-04', 'payout', ' apex ')).toEqual([entries[1]]);
    expect(match('', 'subscription_fee', ' First [TEST] ')).toEqual([entries[4]]);
    expect(match('', '', 'First [test]')).toEqual([entries[4], entries[5]]);
    expect(match('', '', '.*')).toEqual([]);
    const rows = match('2026-04', 'costs', 'TOPSTEP');
    expect(rows.map((x) => x.id)).toEqual(['t4', 't6']);
    expect(computeFundingKpis(rows).netCashflow).toBe(-147.52);
    expect(groupTransactions(rows, 'month', buildAccountLookup(platforms))[0].kpis.totalCost).toBe(147.52);
  });
});

describe('computeFundingKpis', () => {
  it('sums cost (abs of non-payout) and payout, derives net cashflow and ROI', () => {
    const kpis = computeFundingKpis(transactions);
    expect(kpis.totalCost).toBe(159 + 165 + 80);
    expect(kpis.totalPayout).toBe(1200);
    expect(kpis.netCashflow).toBe(1200 - (159 + 165 + 80));
    expect(kpis.roi).toBeCloseTo(kpis.netCashflow / kpis.totalCost, 6);
  });

  it('沒有投入時 ROI 無法定義，包含只有出金的情形', () => {
    const kpis = computeFundingKpis([]);
    expect(kpis.totalCost).toBe(0);
    expect(kpis.totalPayout).toBe(0);
    expect(kpis.netCashflow).toBe(0);
    expect(kpis.roi).toBeNull();
    expect(computeFundingKpis([transactions[1]]).roi).toBeNull();
  });

  it('逐項以分加總，持平的現金流和 ROI 都是 0', () => {
    const rows = [
      { ...transactions[0], amount: -0.1 },
      { ...transactions[2], amount: -0.2 },
      { ...transactions[1], amount: 0.3 },
    ];
    expect(computeFundingKpis(rows)).toEqual({ totalCost: 0.3, totalPayout: 0.3, netCashflow: 0, roi: 0 });
  });
});

describe('parseTransactionAmount', () => {
  it('拒絕負數、零、厘、科學記號和超過 API 上限的帳目', () => {
    for (const raw of ['', ' ', '0', '-0.01', '0.001', '0.0010', '12.345', '1000000.01', 'Infinity', '1e2']) {
      expect(parseTransactionAmount(raw)).toBeNull();
    }
  });

  it('一分、尾零、二十九分及上限不受浮點誤差影響', () => {
    for (const raw of ['.01', '0.29', '1.000', '3.140', '1000000.00']) {
      expect(parseTransactionAmount(raw)).toBe(Number(raw));
    }
  });
});

describe('buildAccountLookup', () => {
  it('maps accountId to account and firm info', () => {
    const lookup = buildAccountLookup(platforms);
    expect(lookup.get('ac-apex-50k')).toEqual({
      accountId: 'ac-apex-50k',
      accountName: 'Apex 50K #1',
      platformId: 'pf-apex',
      platformName: 'Apex Trader Funding',
    });
  });
});

describe('groupTransactions', () => {
  const lookup = buildAccountLookup(platforms);

  it('returns a single group with all transactions when groupBy is none', () => {
    const groups = groupTransactions(transactions, 'none', lookup);
    expect(groups).toHaveLength(1);
    expect(groups[0].transactions).toHaveLength(4);
    expect(groups[0].kpis.netCashflow).toBe(1200 - (159 + 165 + 80));
  });

  it('returns no groups when there are no transactions', () => {
    expect(groupTransactions([], 'none', lookup)).toHaveLength(0);
  });

  it('groups by firm and sorts by label', () => {
    const groups = groupTransactions(transactions, 'firm', lookup);
    expect(groups.map((g) => g.label)).toEqual(['Apex Trader Funding', 'Topstep']);
    expect(groups[0].transactions).toHaveLength(2);
    expect(groups[0].kpis.netCashflow).toBe(1200 - 159);
  });

  it('groups by account', () => {
    const groups = groupTransactions(transactions, 'account', lookup);
    expect(groups.map((g) => g.label).sort()).toEqual(['Apex 50K #1', 'Topstep 50K Combine']);
  });

  it('groups by month and sorts newest first', () => {
    const groups = groupTransactions(transactions, 'month', lookup);
    expect(groups.map((g) => g.key)).toEqual(['2026-04', '2026-03', '2026-02']);
    const april = groups.find((g) => g.key === '2026-04')!;
    expect(april.transactions).toHaveLength(2); // payout(04-05) + reset_fee(04-01)
  });

  it('falls back to accountId as label when the account is unknown', () => {
    const orphan: AccountTransaction = {
      id: 't5',
      accountId: 'ac-unknown',
      type: 'eval_fee',
      amount: -50,
      occurredOn: '2026-05-01',
      note: null,
    };
    const groups = groupTransactions([orphan], 'account', lookup);
    expect(groups[0].label).toBe('ac-unknown');
  });
});
