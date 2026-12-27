import { expect, it, vi } from 'vitest';
import { currentReviewDate, latestTradeDate } from './calendarMonth';
import { buildUrl, parseLocation, readDayOrigin, routeToPatch, TAB_KEYS } from './route';

vi.mock('./apiConfig', () => ({ PORTFOLIO: true, API_BASE_URL: 'https://example.invalid' }));

it('公開版休市預選當月最近交易日，不選未來或上個月，也不覆蓋手動指定的空白日', () => {
  const sunday = '2026-11-15';
  const friday = '2026-11-13';
  const last = latestTradeDate([{ date: friday }, { date: '2026-11-16' }, { date: '2026-10-31' }], sunday);
  expect(currentReviewDate(sunday, last)).toBe(friday);
  expect(currentReviewDate(sunday, last, sunday)).toBe(sunday);
  expect(currentReviewDate(sunday, last, '2026-11-07')).toBe('2026-11-07');
  expect(currentReviewDate(sunday, sunday)).toBe(sunday);
  expect(currentReviewDate(sunday, '2026-10-31')).toBe(sunday);
  expect(currentReviewDate(sunday, latestTradeDate([], sunday))).toBe(sunday);
});

it('公開版的深層連結、返回來源與導覽固定使用六個分頁', () => {
  expect(TAB_KEYS).toEqual(['dashboard', 'tradelog', 'calendar', 'journal', 'reports', 'settings']);
  for (const path of ['/funding', '/funding/', '/oauth/authorize', '/settings/users', '/settings/ai']) {
    expect(parseLocation(path, '', null).tab).toBe('dashboard');
  }
  const blocked = { tab: 'funding', dayPageDate: null, month: null } as const;
  expect(readDayOrigin({ from: 'funding' })).toBe('calendar');
  expect(routeToPatch(blocked).tab).toBe('dashboard');
  expect(buildUrl(blocked)).toBe('/');
  expect(buildUrl(parseLocation('/day/2026-03-10', '', null))).toBe('/day/2026-03-10');
  expect(buildUrl(parseLocation('/calendar', '?month=2026-01', null))).toBe('/calendar?month=2026-01');
});
