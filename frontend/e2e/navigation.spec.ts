import { expect, test, type Locator } from '@playwright/test';

async function wholeTabs(item: Locator) {
  await expect.poll(() => item.evaluate((active) => {
    const track = active.parentElement!;
    const bounds = track.getBoundingClientRect();
    const issues: string[] = [];
    let visible = 0;
    for (const el of track.querySelectorAll('button')) {
      const rect = el.getBoundingClientRect();
      const within = rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1;
      const outside = rect.left >= bounds.right - 1 || rect.right <= bounds.left + 1;
      if (within) visible++;
      if ((!within && !outside) || el.scrollWidth > el.clientWidth + 1) issues.push(el.textContent!);
    }
    if (visible !== 7) issues.push(`${visible} of 7 tabs`);
    return issues;
  }), { timeout: 2000 }).toEqual([]);
}

test('手機主選單在重整、改寬度與切語言時，七個圖示都可見且可直接操作', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/reports', { waitUntil: 'domcontentloaded' });
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  const current = page.locator('nav [aria-current="page"]');
  await expect(current).toHaveAccessibleName('Reports');
  await page.evaluate(() => document.fonts.ready);
  await wholeTabs(current);
  const idleColor = await nav.getByRole('button', { name: 'Journal' })
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  await expect(current).not.toHaveCSS('background-color', idleColor);
  await expect(nav.getByRole('button')).toHaveCount(7);
  await expect(nav.locator('button > svg[aria-hidden="true"]')).toHaveCount(7);
  await expect(nav.locator('[title]')).toHaveCount(0);
  await expect(nav).toHaveText('');
  await expect(nav.getByRole('button', { name: 'Dashboard' })).toBeInViewport({ ratio: 1 });
  await expect(nav.getByRole('button', { name: 'Settings' })).toBeInViewport({ ratio: 1 });
  await expect(page).toHaveURL(/\/reports$/);
  await wholeTabs(current);
  await page.reload({ waitUntil: 'domcontentloaded' });
  for (const width of [320, 360, 375, 390, 429, 480, 568, 610, 640, 641, 768, 1024]) {
    await page.setViewportSize({ width, height: 710 });
    await expect(current).toBeInViewport({ ratio: 1 });
    await wholeTabs(current);
    await expect.poll(() => page.locator('header').first().evaluate((n) => n.scrollWidth - n.clientWidth)).toBe(0);
  }
  await expect(nav.getByRole('button')).toHaveCount(7);
  await page.setViewportSize({ width: 320, height: 710 });
  await page.getByRole('button', { name: 'ZH', exact: true }).click();
  await expect(current).toHaveAccessibleName('分析報表');
  for (const width of [320, 375, 430, 480, 510, 600, 768]) {
    await page.setViewportSize({ width, height: 710 });
    await expect(current).toBeInViewport({ ratio: 1 });
    await wholeTabs(current);
  }
});

test('用 Tab 或方向鍵可抵達七個頁面，聚焦不改變目前頁面', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  const current = nav.locator('[aria-current="page"]');
  const first = nav.getByRole('button', { name: 'Dashboard' });
  const last = nav.getByRole('button', { name: 'Settings' });
  await first.focus();
  for (const name of ['Trade Log', 'Calendar', 'Journal', 'Reports', 'Funding', 'Settings']) {
    await page.keyboard.press('Tab');
    const item = nav.getByRole('button', { name, exact: true });
    await expect(item).toBeFocused();
    await expect(item).toBeInViewport({ ratio: 1 });
    await wholeTabs(item);
  }
  await expect(current).toHaveAccessibleName('Dashboard');
  await last.press('Enter');
  await expect(page).toHaveURL(/\/settings$/);
  await expect(current).toHaveAccessibleName('Settings');
  await last.press('ArrowRight');
  await expect(first).toBeFocused();
  await first.press('End');
  await expect(last).toBeFocused();
  await last.press('Home');
  await expect(first).toBeFocused();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(first).toBeInViewport({ ratio: 1 });
  await wholeTabs(first);
  await first.click();
  await expect(current).toHaveAccessibleName('Dashboard');
  await expect(first).toBeInViewport({ ratio: 1 });
});
