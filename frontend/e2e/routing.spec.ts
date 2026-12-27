import { test, expect, type Page } from '@playwright/test';

/**
 * 網址路由 E2E（mock 模式；docs/plans/2026-11-url-routing.md 驗收 1–8b）。
 * mock 模式每次載入都是已登入，所以深連結登入要先登出再操作。
 */

const nav = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const pathOf = (page: Page) => {
  const u = new URL(page.url());
  return u.pathname + u.search;
};

async function logout(page: Page) {
  await page.getByRole('button', { name: 'User menu · KD', exact: true }).click();
  await page.getByRole('button', { name: 'Log Out', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Log In', exact: true })).toBeVisible();
}

async function login(page: Page) {
  await page.getByLabel('Email').fill('route@e2e.test');
  await page.getByLabel('Password', { exact: true }).fill('whatever123');
  await page.getByRole('button', { name: 'Log In', exact: true }).click();
}

/** Calendar 頁月曆的任一可點日格（有交易為 "Day N: …"，沒交易為 "N, no trades"）。 */
const firstDayCell = (page: Page) => page.getByRole('button', { name: /^(Day )?\d+(:|, no trades)/ }).first();

test('總覽期間能直接開啟、重整及從當日頁返回，切期間不製造多次上一頁', async ({ page }) => {
  await page.goto('/?range=2026-08');
  await expect(nav(page, 'Aug 2026')).toHaveAttribute('aria-pressed', 'true');
  await nav(page, 'Quarter').click();
  await expect(page).toHaveURL(/\/\?range=quarter$/);
  await firstDayCell(page).click();
  await expect(page.getByRole('textbox', { name: 'Daily notes' })).toBeFocused();
  await nav(page, 'Open day page').click();
  await expect(page).toHaveURL(/\/day\//);
  await page.reload();
  await nav(page, 'Back').click();
  await expect(nav(page, 'Quarter')).toHaveAttribute('aria-pressed', 'true');
  expect(pathOf(page)).toBe('/?range=quarter');
  await nav(page, 'All').click();
  expect(pathOf(page)).toBe('/');
});

test('週報記住選取的週一與行為分析範圍，翻週不新增上一頁', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 20, 12));
  await page.goto('/?range=year');
  await nav(page, 'Reports').click();
  const week = page.getByRole('region', { name: 'Weekly Review' });
  await nav(page, 'Previous week').click();
  await week.getByRole('button', { name: 'All time', exact: true }).click();
  expect(pathOf(page)).toBe('/reports?week=2026-11-30&behavior=all');
  await page.getByRole('button', { name: /Worst trading day/ }).click();
  await expect(page).toHaveURL(/\/day\//);
  await page.reload();
  await nav(page, 'Back').click();
  await expect(week).toContainText('2026-11-30 – 2026-12-06');
  await expect(week.getByRole('button', { name: 'All time' })).toHaveAttribute('aria-pressed', 'true');
  await page.clock.setFixedTime(new Date(2026, 11, 27, 12));
  await page.reload();
  await expect(week).toContainText('2026-11-30 – 2026-12-06');
  await nav(page, 'Next week').click();
  expect(pathOf(page)).toBe('/reports?week=2026-12-07');
  await page.goBack();
  await expect(nav(page, 'Year')).toHaveAttribute('aria-pressed', 'true');
});

test('背景分頁跨月，總覽本月重算，指定月份和月曆仍保留', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 31, 23, 55));
  await page.goto('/?range=month');
  const metrics = page.getByRole('group', { name: 'Overview metrics' });
  await expect(metrics).toContainText('%');
  await expect(page.getByText(/This month · Oct 2026/)).toBeVisible();
  await page.clock.setFixedTime(new Date(2026, 10, 1, 0, 1));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText(/This month · Nov 2026/)).toBeVisible();
  await expect(metrics).not.toContainText('%');
  await nav(page, 'Go to October 2026 · latest month with trades').click();
  await expect(metrics).toContainText('%');
  await nav(page, 'Calendar').click();
  await expect(page).toHaveURL(/\/calendar\?month=2026-10$/);
  await page.clock.setFixedTime(new Date(2027, 0, 1, 9));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await nav(page, 'Dashboard').click();
  await expect(nav(page, 'Oct 2026')).toHaveAttribute('aria-pressed', 'true');
  await nav(page, 'Calendar').click();
  await expect(page).toHaveURL(/\/calendar\?month=2026-10$/);
  await nav(page, 'Next month').click();
  await expect(page).toHaveURL(/\/calendar\?month=2026-11$/);
});

test('背景分頁跨週時更新上週，但不覆蓋指定週', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 20, 23, 59));
  await page.goto('/reports');
  const week = page.getByRole('region', { name: 'Weekly Review' });
  await expect(week).toContainText('2026-12-07 – 2026-12-13');
  await page.clock.setFixedTime(new Date(2026, 11, 21, 0, 2));
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  await expect(week).toContainText('2026-12-14 – 2026-12-20');
  await nav(page, 'Previous week').click();
  await page.clock.setFixedTime(new Date(2026, 11, 29, 12));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(week).toContainText('2026-12-07 – 2026-12-13');
  await expect(week).toContainText('3 weeks ago');
});

test('1 在 Settings 重新整理仍在 Settings', async ({ page }) => {
  await page.goto('/');
  await nav(page, 'Settings').click();
  await expect(page).toHaveURL(/\/settings$/);
  await page.reload();
  await expect(nav(page, 'Settings')).toHaveAttribute('aria-current', 'page');
  expect(pathOf(page)).toBe('/settings');
});

test('2 切分頁留下瀏覽紀錄：上一頁兩次回 Dashboard、下一頁到 Trade Log', async ({ page }) => {
  await page.goto('/');
  await nav(page, 'Trade Log').click();
  await nav(page, 'Calendar').click();
  await page.goBack();
  await expect(nav(page, 'Trade Log')).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await expect(nav(page, 'Dashboard')).toHaveAttribute('aria-current', 'page');
  expect(pathOf(page)).toBe('/');
  await page.goForward();
  await expect(nav(page, 'Trade Log')).toHaveAttribute('aria-current', 'page');
  expect(pathOf(page)).toBe('/trades');
});

test('3 直接開 /day/… 顯示當日頁、亮 Calendar；返回鈕回 Calendar', async ({ page }) => {
  await page.goto('/day/2026-05-11');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('11');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('2026');
  await expect(nav(page, 'Calendar')).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Calendar', level: 1 })).toBeVisible();
  expect(pathOf(page)).toMatch(/^\/calendar/);
});

test('4 當日頁翻日不留紀錄、返回鈕走 back、貼網址進來的返回不離開 app', async ({ page }) => {
  // 一輪：從 Calendar 點某天，翻三天，上一頁一次回 Calendar。
  await page.goto('/calendar');
  await firstDayCell(page).click();
  await expect(page).toHaveURL(/\/day\//);
  const next = page.getByRole('button', { name: 'Next day', exact: true });
  for (let i = 0; i < 3; i++) await next.click();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Calendar', level: 1 })).toBeVisible();
  expect(pathOf(page)).toMatch(/^\/calendar/);

  // 二輪：進當日頁、翻一天、按頁內返回 -> Calendar；下一頁會回當日頁（證明走的是 back）。
  await firstDayCell(page).click();
  await next.click();
  const dayUrl = pathOf(page);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Calendar', level: 1 })).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(new RegExp(`${dayUrl}$`));

  // 三輪：直接開 /day/…、翻一天、按頁內返回 -> 仍在 app 內的 Calendar。
  await page.goto('/day/2026-05-11');
  await next.click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Calendar', level: 1 })).toBeVisible();
  expect(pathOf(page)).toMatch(/^\/calendar/);
});

test('5 切月、今天在重新整理後都保持，網址帶 ?month=', async ({ page }) => {
  await page.goto('/calendar?month=2026-05');
  await expect(page.getByText('May 2026').first()).toBeVisible();
  await page.getByRole('button', { name: 'Previous month', exact: true }).click();
  await expect(page.getByText('Apr 2026').or(page.getByText('April 2026')).first()).toBeVisible();
  expect(pathOf(page)).toBe('/calendar?month=2026-04');
  await page.reload();
  expect(pathOf(page)).toBe('/calendar?month=2026-04');
  await expect(page.getByText('April 2026').or(page.getByText('Apr 2026')).first()).toBeVisible();

  const now = new Date();
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await expect.poll(() => pathOf(page)).toBe(`/calendar?month=${thisMonth}`);
  await page.reload();
  expect(pathOf(page)).toBe(`/calendar?month=${thisMonth}`);
  await expect(page.getByRole('heading', { name: 'Calendar', level: 1 })).toBeVisible();
});

test('6 不認得的路徑回 Dashboard，網址改寫成 /', async ({ page }) => {
  await page.goto('/nope');
  await expect(nav(page, 'Dashboard')).toHaveAttribute('aria-current', 'page');
  await expect.poll(() => pathOf(page)).toBe('/');
});

test('7 深連結：登出後上一頁仍顯示登入卡，登入後落在原本要去的頁面', async ({ page }) => {
  await page.goto('/');
  await nav(page, 'Trade Log').click();
  await nav(page, 'Reports').click();
  await expect(page).toHaveURL(/\/reports$/);
  await logout(page);
  expect(pathOf(page)).toBe('/');
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Log In', exact: true })).toBeVisible();
  expect(pathOf(page)).toBe('/trades');
  await login(page);
  await expect(nav(page, 'Trade Log')).toHaveAttribute('aria-current', 'page');
  expect(pathOf(page)).toBe('/trades');
});

test('8 在 Reports 登出 -> /；再登入 -> Dashboard；重新整理仍是 Dashboard', async ({ page }) => {
  await page.goto('/reports');
  await expect(nav(page, 'Reports')).toHaveAttribute('aria-current', 'page');
  await logout(page);
  expect(pathOf(page)).toBe('/');
  await login(page);
  await expect(nav(page, 'Dashboard')).toHaveAttribute('aria-current', 'page');
  expect(pathOf(page)).toBe('/');
  await page.reload();
  await expect(nav(page, 'Dashboard')).toHaveAttribute('aria-current', 'page');
  expect(pathOf(page)).toBe('/');
});

test('8b 從 Dashboard 月曆點進當日頁，導覽列亮 Dashboard；重新整理與上一頁／下一頁後仍亮 Dashboard', async ({ page }) => {
  await page.goto('/');
  await firstDayCell(page).click();
  await expect(page.getByRole('textbox', { name: 'Daily notes' })).toBeFocused();
  await nav(page, 'Open day page').click();
  await expect(page).toHaveURL(/\/day\//);
  await expect(nav(page, 'Dashboard')).toHaveAttribute('aria-current', 'page');
  await page.reload();
  await expect(page).toHaveURL(/\/day\//);
  await expect(nav(page, 'Dashboard')).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await expect(nav(page, 'Dashboard')).toHaveAttribute('aria-current', 'page');
  expect(pathOf(page)).toBe('/');
  await page.goForward();
  await expect(page).toHaveURL(/\/day\//);
  await expect(nav(page, 'Dashboard')).toHaveAttribute('aria-current', 'page');
});
