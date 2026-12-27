import { test, expect, type Locator, type Page } from '@playwright/test';

const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 23, 12));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('[data-sol-dial]')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
});

test('紙鍵滑過只顯示停留的名稱，不佔空間，鍵盤與 Escape 亦可操作', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  const tip = page.getByRole('tooltip');
  const reports = button(nav, 'Reports');
  const rect = await reports.boundingBox();
  await button(nav, 'Calendar').hover();
  await reports.hover();
  await expect(tip).toHaveText('Reports');
  await expect(tip).toBeInViewport({ ratio: 1 });
  expect(await reports.boundingBox()).toEqual(rect);
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
  await button(nav, 'Dashboard').focus();
  await page.keyboard.press('ArrowRight');
  await expect(tip).toHaveText('Trade Log');
  await expect(button(nav, 'Trade Log')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(tip).toBeHidden();
  await expect(button(nav, 'Trade Log')).toHaveAttribute('aria-current', 'page');
});

test('欄頭、表單及心情可查名，提示不會攔截點擊或跟著已關閉的表單', async ({ page }) => {
  const tip = page.getByRole('tooltip');
  const calm = button(page, 'Calm');
  await calm.hover();
  await expect(tip).toHaveText('Calm');
  await calm.click();
  await expect(tip).toBeHidden();
  await expect(calm).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Trade Log').click();
  await page.getByRole('columnheader', { name: 'Strategies' }).hover();
  await expect(tip).toHaveText('Strategies');
  await button(page, '+ Add Trade').click();
  const form = page.getByRole('dialog');
  await button(form, 'Time').click();
  const entry = form.getByLabel('Entry time (optional)', { exact: true });
  await form.locator('label[for="' + await entry.getAttribute('id') + '"]').hover();
  await expect(tip).toHaveText('Entry time (optional)');
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();
  await expect(tip).toBeHidden();
  await button(page, 'ZH').click();
  await expect(tip).toBeHidden();
  await page.mouse.move(20, 150);
  await button(page, 'EN').hover();
  await expect(tip).toHaveText('切換為英文');
});

test('W 和 L 各自標示平均盈虧，績效環和 R 的參考金額也能查名', async ({ page }) => {
  const main = page.getByRole('main');
  const tip = page.getByRole('tooltip');
  for (const [short, name] of [['W', 'Average win'], ['L', 'Average loss']]) {
    const mark = main.locator('abbr').and(main.getByText(short, { exact: true }));
    await expect(mark).toHaveAccessibleName(name);
    await mark.hover();
    await expect(tip).toHaveText(name);
  }
  await main.locator('svg[data-hint="Avg Win/Loss"]').hover();
  await expect(tip).toHaveText('Avg Win/Loss');
  await button(page, 'Reports').click();
  await main.locator('summary').filter({ hasText: '1R ≈' }).hover();
  await expect(tip).toHaveText('Average loss');
});

test('交易欄 R 和個人檔案的鉛筆可查名，提示不把帳號資料複製到畫面上', async ({ page }) => {
  const tip = page.getByRole('tooltip');
  await button(page, 'Trade Log').click();
  await page.getByRole('columnheader').getByText('R', { exact: true }).hover();
  await expect(tip).toHaveText('R multiple');
  await button(page, 'Settings').click();
  const identity = page.getByRole('main').getByRole('button', { name: /Keel Demo/ });
  await identity.locator('svg').hover();
  await expect(tip).toHaveText('Profile');
  await identity.click();
  await expect(tip).toBeHidden();
});

test('逐筆筆記的兩個加號、輸入區與旗標各有名稱，點圖示直接聚焦', async ({ page }) => {
  const tip = page.getByRole('tooltip');
  await page.locator('main li button[data-return-focus^="overview-"]').first().click();
  const dialog = page.getByRole('dialog').first();
  const review = dialog.getByRole('group', { name: 'Mistake Review' });
  for (const [group, name] of [['Emotions', 'Add emotion'], ['Mistake Review', 'Add mistake']]) {
    const section = dialog.getByRole('group', { name: group });
    const field = section.getByRole('textbox', { name });
    const plus = section.locator('label svg');
    await field.hover();
    await expect(tip).toHaveText(name);
    await plus.hover();
    await expect(tip).toHaveText(name);
    await plus.click();
    await expect(field).toBeFocused();
    await expect(tip).toBeHidden();
  }
  await review.locator('svg').first().hover();
  await expect(tip).toHaveText('Mistake Review');
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
  await expect(dialog).toBeHidden();
});

test('窄版底部提示在可視區內，捲動或開啟選單即清除', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  const tip = page.getByRole('tooltip');
  const settings = button(page.locator('header nav'), 'Settings');
  await settings.hover();
  await expect(tip).toHaveText('Settings');
  await expect(tip).toBeInViewport({ ratio: 1 });
  const bounds = (await settings.boundingBox())!;
  const hint = (await tip.boundingBox())!;
  expect(hint.y + hint.height).toBeLessThan(bounds.y);
  await page.mouse.move(170, 440);
  await expect(tip).toBeHidden();
  const month = button(page, 'Choose month');
  await month.hover();
  await expect(tip).toBeVisible();
  await page.mouse.wheel(0, 200);
  await expect(tip).toBeHidden();
  await month.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(tip).toBeHidden();
});

test('跨畫面移到績效開關，捲動定位後第一次停留就顯示名稱', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  const tip = page.getByRole('tooltip');
  const actions = button(page, 'Customize');
  await expect(actions).not.toBeInViewport();
  await actions.hover();
  await expect(tip).toHaveText('Customize');
  await expect(tip).toBeInViewport({ ratio: 1 });
  await actions.click();
  await expect(tip).toBeHidden();
});

test.describe('觸控', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('點一次直接換頁，沒有延遲出現的名稱泡泡', async ({ page }) => {
    const tab = button(page.locator('header nav'), 'Journal');
    await tab.tap();
    await expect(tab).toHaveAttribute('aria-current', 'page');
    // 超過滑鼠提示的延遲，防止模擬滑鼠事件留下提示。
    await page.waitForTimeout(450);
    await expect(page.getByRole('tooltip')).toBeHidden();
  });
});
