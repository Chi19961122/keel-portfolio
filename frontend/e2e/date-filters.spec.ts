import { expect, test, type Page } from '@playwright/test';

async function resume(page: Page, date: Date) {
  await page.clock.setFixedTime(date);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
}

test('跨年恢復時「今天」保持選取，單日自訂即使等於今天仍固定，桌面手機一致', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 31, 23, 58));
  await page.goto('/trades');
  const main = page.getByRole('main');
  const range = main.getByRole('button', { name: /^Date range/ });
  const today = main.getByRole('button', { name: 'Today', exact: true });
  await today.click();
  await expect(range).toHaveAccessibleName(/Dec 31, 2026/);
  await resume(page, new Date(2027, 0, 1, 0, 3));
  await expect(range).toHaveAccessibleName(/Jan 1, 2027/);
  await expect(today).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 320, height: 700 });
  await main.getByRole('button', { name: /Filters & sort/ }).click();
  await expect(today).toHaveAttribute('aria-pressed', 'true');
  await range.click();
  const picker = page.getByRole('dialog', { name: 'Date range' });
  await picker.getByRole('button', { name: 'Jan 1, 2027' }).click();
  await picker.getByRole('button', { name: 'Done' }).click();
  await expect(today).toHaveAttribute('aria-pressed', 'false');
  await resume(page, new Date(2027, 0, 2, 0, 1));
  await expect(range).toHaveAccessibleName(/Jan 1, 2027/);
  await today.click();
  await expect(range).toHaveAccessibleName(/Jan 2, 2027/);
  await resume(page, new Date(2027, 0, 3, 1));
  await expect(range).toHaveAccessibleName(/Jan 3, 2027/);
  const pills = main.getByRole('group', { name: 'Date range' }).getByRole('button');
  await expect(pills).toHaveCount(5);
  for (const pill of await pills.all()) await expect(pill).toBeInViewport({ ratio: 0.99 });
  await today.press('Tab');
  const week = main.getByRole('button', { name: 'This Week' });
  await expect(week).toBeFocused();
  await week.press('Enter');
  await expect(range).toHaveAccessibleName(/Dec 28, 2026.*Jan 3, 2027/);
  expect(await main.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
});

test('日誌的本週跨週更新，背景分頁返回後按本季不沿用舊季度', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 27, 23, 57));
  await page.goto('/journal');
  const main = page.getByRole('main');
  const range = main.getByRole('button', { name: /^Date range/ });
  await main.getByRole('button', { name: 'This Week' }).click();
  await expect(range).toHaveAccessibleName(/Dec 21, 2026.*Dec 27, 2026/);
  await resume(page, new Date(2026, 11, 28, 0, 1));
  await expect(range).toHaveAccessibleName(/Dec 28, 2026.*Jan 3, 2027/);
  await page.setViewportSize({ width: 375, height: 700 });
  await resume(page, new Date(2027, 0, 1, 0, 2));
  await main.getByRole('button', { name: 'This Quarter' }).click();
  await expect(range).toHaveAccessibleName(/Jan 1, 2027.*Mar 31, 2027/);
  await resume(page, new Date(2027, 3, 1, 0, 1));
  await expect(range).toHaveAccessibleName(/Apr 1, 2027.*Jun 30, 2027/);
});

test('帳本停留跨年後，原本省略的年份自動補上', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 31, 23, 55));
  await page.goto('/funding');
  const date = page.getByRole('row').filter({ hasText: 'First payout' }).getByRole('cell').first();
  await expect(date).toHaveText('Apr 5');
  await resume(page, new Date(2027, 0, 1, 0, 1));
  await expect(date).toHaveText('Apr 5, 2026');
});
