import { describe, expect, it } from 'vitest';
import { markWeekRead, parseDashboard, unreadWeeklyAccounts } from './dashboardPreferences';

const range = { from: '2026-12-07', to: '2026-12-13' };
const trades = [
  { accountId: 'a', date: '2026-12-07' }, { accountId: 'a', date: '2026-12-09' },
  { accountId: 'b', date: '2026-12-13' }, { accountId: 'c', date: '2026-12-14' },
];

describe('總覽偏好', () => {
  it('不讀用無來源或損壞的內容，只接受已知指標的布林值', () => {
    const defaults = parseDashboard(null);
    expect(defaults.showCents).toBe(false);
    expect(parseDashboard('{"showCents":true}').showCents).toBe(true);
    expect(parseDashboard('{"showCents":"true"}').showCents).toBe(false);
    expect(defaults.kpiVisible).toMatchObject({ balance: false, maxdd: true, netpnl: true });
    for (const raw of ['2026-12-07', '{', 'null', '[]', '{"kpiVisible":null}', '"oops"']) {
      expect(parseDashboard(raw)).toEqual(defaults);
    }
    const stored = parseDashboard(JSON.stringify({ kpiVisible: { balance: true, maxdd: false, netpnl: 0, custom: true } }));
    expect(stored.kpiVisible).toEqual({ ...defaults.kpiVisible, balance: true, maxdd: false });
    expect(parseDashboard(JSON.stringify(stored))).toEqual(stored);
    expect(parseDashboard(null)).toEqual(defaults);
  });

  it('只讀取有效週次和帳戶識別，不把錯誤內容當成已讀', () => {
    for (const weeklyRead of [{}, { from: '2026-02-30', accountIds: ['a'] }, { from: range.from, accountIds: [1] }]) {
      expect(parseDashboard(JSON.stringify({ weeklyRead })).weeklyRead).toBeNull();
    }
    const weeklyRead = { from: range.from, accountIds: ['a', 'a', 'b'] };
    expect(parseDashboard(JSON.stringify({ weeklyRead })).weeklyRead).toEqual({ from: range.from, accountIds: ['a', 'b'] });
  });

  it('只記這週有交易的帳戶，讀過甲不影響乙，跨週後舊標記失效', () => {
    expect(unreadWeeklyAccounts(trades, range, null)).toEqual(['a', 'b']);
    const a = markWeekRead(null, range.from, ['a']);
    expect(unreadWeeklyAccounts(trades, range, a)).toEqual(['b']);
    expect(markWeekRead(a, range.from, ['a'])).toBe(a);
    const both = markWeekRead(a, range.from, ['a', 'b']);
    expect(unreadWeeklyAccounts(trades, range, both)).toEqual([]);
    expect(markWeekRead(both, '2026-12-14', [])).toBe(both);
    const next = markWeekRead(both, '2026-12-14', ['c']);
    expect(next).toEqual({ from: '2026-12-14', accountIds: ['c'] });
    expect(unreadWeeklyAccounts(trades, range, next)).toEqual(['a', 'b']);
  });
});
