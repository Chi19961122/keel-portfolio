import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  PAGE_STATE_DEFAULTS,
  buildEntryState,
  buildUrl,
  buildUrlFromState,
  isInAppEntry,
  monthKeyFromOffset,
  monthOffsetFromKey,
  parseLocation,
  routeToPatch,
  type RouteState,
} from './route';
import { setTodayForTesting } from './today';

beforeEach(() => setTodayForTesting(new Date(2026, 10, 14)));
afterEach(() => setTodayForTesting(null));

describe('parseLocation / buildUrl 來回轉換', () => {
  const cases: [string, string, RouteState][] = [
    ['/', '', { tab: 'dashboard', dayPageDate: null, month: null }],
    ['/', '?range=month', { tab: 'dashboard', dayPageDate: null, month: null, dashboardRange: 'month' }],
    ['/', '?range=year', { tab: 'dashboard', dayPageDate: null, month: null, dashboardRange: 'year' }],
    ['/', '?range=quarter', { tab: 'dashboard', dayPageDate: null, month: null, dashboardRange: 'quarter' }],
    ['/', '?range=2026-08', { tab: 'dashboard', dayPageDate: null, month: null, dashboardRange: 'month:2026-08' }],
    ['/trades', '', { tab: 'tradelog', dayPageDate: null, month: null }],
    ['/calendar', '', { tab: 'calendar', dayPageDate: null, month: null }],
    ['/calendar', '?month=2026-05', { tab: 'calendar', dayPageDate: null, month: '2026-05' }],
    ['/journal', '', { tab: 'journal', dayPageDate: null, month: null }],
    ['/reports', '', { tab: 'reports', dayPageDate: null, month: null }],
    ['/reports', '?week=2026-11-09', { tab: 'reports', dayPageDate: null, month: null, reviewWeek: '2026-11-09' }],
    ['/reports', '?behavior=all', { tab: 'reports', dayPageDate: null, month: null, reviewAllTime: true }],
    ['/reports', '?week=2026-11-02&behavior=all', {
      tab: 'reports', dayPageDate: null, month: null, reviewWeek: '2026-11-02', reviewAllTime: true,
    }],
    ['/funding', '', { tab: 'funding', dayPageDate: null, month: null }],
    ['/settings', '', { tab: 'settings', dayPageDate: null, month: null }],
    ['/day/2026-05-11', '', { tab: 'calendar', dayPageDate: '2026-05-11', month: null }],
  ];
  for (const [path, search, route] of cases) {
    it(`${path}${search}`, () => {
      expect(parseLocation(path, search, null)).toEqual(route);
      expect(buildUrl(route)).toBe(`${path}${search}`);
    });
  }
});

describe('不正規輸入回退', () => {
  it('總覽與週報各自解析，週次只接受有效且不在未來的週一', () => {
    for (const range of ['all', '2026-13', 'month:2026-01', 'quarterly', '2026-00', '0']) {
      expect(buildUrl(parseLocation('/', '?range=' + range, null))).toBe('/');
    }
    for (const week of ['2026-02-30', '2026-11-10', '2026-11-16', '2026-01-05T00:00:00Z', '-2']) {
      expect(buildUrl(parseLocation('/reports', '?week=' + week + '&behavior=other', null))).toBe('/reports');
    }
    const params = '?range=year&week=2026-11-02&behavior=all';
    expect(buildUrl(parseLocation('/calendar', params, null))).toBe('/calendar');
    expect(buildUrl(parseLocation('/day/2026-11-13', params, { from: 'reports' }))).toBe('/day/2026-11-13');
    expect(buildUrl(parseLocation('/', params, null))).toBe('/?range=year');
    expect(buildUrl(parseLocation('/reports', params, null))).toBe('/reports?week=2026-11-02&behavior=all');
  });
  it('未知路徑 → Dashboard', () => {
    expect(parseLocation('/nope', '', null)).toEqual({ tab: 'dashboard', dayPageDate: null, month: null });
  });
  it('非法日期 → Dashboard', () => {
    expect(parseLocation('/day/2026-13-40', '', null).dayPageDate).toBeNull();
    expect(parseLocation('/day/2026-02-30', '', null).tab).toBe('dashboard');
    expect(parseLocation('/day/abc', '', null).dayPageDate).toBeNull();
  });
  it('非法月份被忽略；其他路徑的 ?month= 一律忽略', () => {
    expect(parseLocation('/calendar', '?month=abc', null).month).toBeNull();
    expect(parseLocation('/calendar', '?month=2026-13', null).month).toBeNull();
    expect(parseLocation('/trades', '?month=2026-05', null).month).toBeNull();
    expect(parseLocation('/', '?month=2026-05', null).month).toBeNull();
  });
  it('/?resetToken=x 得到 Dashboard 且不丟例外', () => {
    expect(() => parseLocation('/', '?resetToken=x', null)).not.toThrow();
    expect(parseLocation('/', '?resetToken=x', null)).toEqual({ tab: 'dashboard', dayPageDate: null, month: null });
  });
});

describe('/day/… 的來源分頁', () => {
  it('state 來源 dashboard → dashboard', () => {
    expect(parseLocation('/day/2026-05-11', '', { inApp: true, from: 'dashboard' }).tab).toBe('dashboard');
  });
  it('state 為 null → calendar', () => {
    expect(parseLocation('/day/2026-05-11', '', null).tab).toBe('calendar');
  });
  it('state 來源不合法 → calendar', () => {
    expect(parseLocation('/day/2026-05-11', '', { inApp: true, from: 'bogus' }).tab).toBe('calendar');
    expect(parseLocation('/day/2026-05-11', '', { from: 42 }).tab).toBe('calendar');
    expect(parseLocation('/day/2026-05-11', '', 'str').tab).toBe('calendar');
  });
});

describe('月份換算', () => {
  it('offset 與月份互轉', () => {
    expect(monthKeyFromOffset(0)).toBe('2026-11');
    expect(monthKeyFromOffset(-1)).toBe('2026-10');
    expect(monthKeyFromOffset(-10)).toBe('2026-01');
    expect(monthKeyFromOffset(-11)).toBe('2025-12');
    expect(monthKeyFromOffset(2)).toBe('2027-01');
    for (const o of [-30, -11, -1, 0, 1, 2, 14]) expect(monthOffsetFromKey(monthKeyFromOffset(o))).toBe(o);
  });
});

describe('buildUrlFromState', () => {
  const base = { ...PAGE_STATE_DEFAULTS, tab: 'calendar' as const, calendarMonth: '2026-10' };
  it('Calendar 月份已決定才帶 ?month=', () => {
    expect(buildUrlFromState(base)).toBe('/calendar?month=2026-10');
    expect(buildUrlFromState({ ...base, calendarMonth: null })).toBe('/calendar');
  });
  it('非 Calendar 頁不帶月份', () => {
    expect(buildUrlFromState({ ...base, tab: 'dashboard' })).toBe('/');
    expect(buildUrlFromState({ ...base, tab: 'tradelog' })).toBe('/trades');
  });
  it('當日頁優先', () => {
    expect(buildUrlFromState({ ...base, dayPageDate: '2026-05-11' })).toBe('/day/2026-05-11');
  });
});

describe('entry state 與 patch', () => {
  it('回到沒有參數的原頁要恢復預設，不清除其他頁面暫存的選項', () => {
    expect(routeToPatch(parseLocation('/', '', null))).toMatchObject({ dashboardRange: 'all' });
    expect(routeToPatch(parseLocation('/reports', '', null))).toMatchObject({ reviewWeek: null, reviewAllTime: false });
    expect(routeToPatch(parseLocation('/day/2026-11-10', '', { from: 'reports' }))).not.toHaveProperty('reviewWeek');
    expect(routeToPatch(parseLocation('/calendar', '', null))).not.toHaveProperty('dashboardRange');
  });
  it('push 的 state：一般頁只有 inApp，當日頁帶來源', () => {
    expect(buildEntryState({ tab: 'reports', dayPageDate: null, month: null })).toEqual({ inApp: true });
    expect(buildEntryState({ tab: 'journal', dayPageDate: '2026-05-11', month: null })).toEqual({
      inApp: true,
      from: 'journal',
    });
    expect(isInAppEntry({ inApp: true })).toBe(true);
    expect(isInAppEntry(null)).toBe(false);
    expect(isInAppEntry({})).toBe(false);
  });
  it('routeToPatch 只有帶 month 才寫 calendarMonth，且一律清整頁筆記', () => {
    expect(routeToPatch({ tab: 'tradelog', dayPageDate: null, month: null })).toEqual({
      tab: 'tradelog',
      dayPageDate: null,
      journalPageTrade: null,
    });
    expect(routeToPatch({ tab: 'calendar', dayPageDate: null, month: '2026-05' })).toEqual({
      tab: 'calendar',
      dayPageDate: null,
      journalPageTrade: null,
      calendarMonth: '2026-05',
    });
  });
});
