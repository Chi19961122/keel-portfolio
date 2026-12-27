import { expect, test, type Page } from '@playwright/test';

const month = (page: Page) => page.getByRole('region', { name: 'Monthly summary' });
const curve = (page: Page) => month(page).getByRole('slider', { name: 'Month-to-date P&L by day' });
const nav = (page: Page) => page.getByRole('navigation', { name: 'Main navigation' });
const day = (page: Page, iso: string) => page.locator(`button[data-date="${iso}"]`);

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 22, 12));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(curve(page)).toBeVisible();
});

test('日輪預設日景，切換夜色後刷新、切頁及重回首頁都保留偏好', async ({ page }) => {
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'Toggle theme' }).click();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await nav(page).getByRole('button', { name: 'Reports' }).click();
  await expect(page).toHaveURL(/\/reports$/);
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await nav(page).getByRole('button', { name: 'Dashboard' }).click();
  await expect(curve(page)).toBeVisible();
  await expect(root).toHaveAttribute('data-theme', 'dark');
});

test('逐日曲線、當日與月曆同步，來回瀏覽不搶走滑桿焦點或遺失草稿', async ({ page }) => {
  const slider = curve(page);
  const note = page.getByRole('textbox', { name: 'Daily notes' });
  await day(page, '2026-10-22').click();
  await expect(note).toBeFocused();
  await note.fill('日輪覆盤');
  await slider.press('Home');
  await expect(day(page, '2026-10-01')).toHaveAttribute('aria-pressed', 'true');
  await expect(slider).toHaveAccessibleName('Month-to-date P&L by day');
  await expect(slider).toHaveAttribute('aria-valuetext', /Oct 1, 2026/);
  await slider.press('ArrowRight');
  await expect(slider).toBeFocused();
  await expect(day(page, '2026-10-02')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /Add trade for Oct 2, 2026/ })).toBeVisible();
  await slider.press('End');
  await expect(day(page, '2026-10-31')).toHaveAttribute('aria-pressed', 'true');
  await day(page, '2026-10-22').click();
  await expect(slider).toHaveValue('21');
  await expect(note).toBeFocused();
  await expect(note).toHaveText('日輪覆盤');
});

test('首頁與完整月曆顯示相同的月勝率，手機的曲線讀值避開摘要', async ({ page }) => {
  const summary = month(page);
  const rate = summary.getByRole('definition').first();
  await expect(rate).toHaveText(/^\d+\.\d%$/);
  const label = await rate.innerText();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 710 });
    const facts = (await summary.locator('dl').boundingBox())!;
    const slider = curve(page);
    await slider.focus();
    const readout = (await summary.locator('time').boundingBox())!;
    expect(readout.y + readout.height).toBeLessThanOrEqual(facts.y);
    expect(readout.x).toBeGreaterThanOrEqual(0);
  }
  await nav(page).getByRole('button', { name: 'Calendar' }).click();
  await expect(summary).toContainText(label);
});

test('總覽日期按週對齊，選取後保留數字位置和操作空間', async ({ page }) => {
  await page.getByRole('button', { name: 'Show month grid' }).click();
  const grid = page.getByRole('group', { name: 'October 2026' });
  for (const [width, height] of [[1440, 900], [901, 810], [390, 844], [320, 675]]) {
    await page.setViewportSize({ width, height });
    const cells = grid.locator('button[data-date]');
    await expect(cells).toHaveCount(31);
    // 同列包含空白日、交易日及選中日，日期下方留給金額與正負號。
    const alignment = await cells.evaluateAll(buttons => {
      const rows = new Map<number, number[]>();
      for (const button of buttons) {
        const top = button.getBoundingClientRect().top;
        const label = button.querySelector('span')!.getBoundingClientRect();
        const row = rows.get(top) ?? [];
        row.push(label.top - top);
        rows.set(top, row);
      }
      return [...rows.values()].map(row => Math.max(...row) - Math.min(...row));
    });
    expect(alignment).toHaveLength(5);
    expect(Math.max(...alignment)).toBeLessThanOrEqual(1);
    if (width === 1440) {
      const title = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
      const dock = (await nav(page).boundingBox())!;
      expect(title.y).toBeGreaterThan(dock.y + dock.height);
    }
  }
  const dayButton = day(page, '2026-10-08');
  await dayButton.click();
  await expect(dayButton).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('textbox', { name: 'Daily notes' })).toBeFocused();
});

test('月末累計可逐分核對，切換帳戶與月份後不沿用前一條曲線', async ({ page }) => {
  const slider = curve(page);
  const verify = async () => {
    await slider.press('End');
    const total = await month(page).locator('data').textContent();
    expect(total).toBeTruthy();
    const selected = await slider.getAttribute('aria-valuetext');
    expect(selected?.endsWith(total!)).toBeTruthy();
    return total;
  };
  const first = await verify();
  await page.getByRole('button', { name: /Apex Trader Funding · Apex 50K #1/ }).first().click();
  await page.getByRole('button', { name: 'Select all visible (7)' }).click();
  await page.keyboard.press('Escape');
  await expect(month(page).locator('data')).not.toHaveText(first!);
  await verify();
  await page.getByRole('button', { name: 'Next month', exact: true }).click();
  await expect(day(page, '2026-11-30')).toBeVisible();
  if (await slider.count()) {
    await verify();
    await expect(slider).toHaveAttribute('aria-valuetext', /Nov 30, 2026/);
  }
  await day(page, '2026-11-01').focus();
  await page.keyboard.press('Shift+PageDown');
  await expect(day(page, '2027-11-01')).toBeFocused();
  await expect(slider).toHaveCount(0);
  await expect(month(page).locator('data')).toHaveCount(0);
  await expect(month(page)).not.toContainText('$0');
});

test('頁首與手機七頁選單都可點，桌面並排、窄版金額與曲線先於日輪', async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 860 });
    const calendar = page.getByRole('group', { name: 'October 2026' });
    await expect(calendar).toBeVisible();
    const head = (await month(page).boundingBox())!;
    const chart = (await curve(page).boundingBox())!;
    const days = (await calendar.boundingBox())!;
    await expect(calendar.locator('canvas')).toBeVisible();
    if (width > 760) {
      expect(days.x + days.width).toBeLessThan(head.x);
      expect(days.x + days.width).toBeLessThan(chart.x);
      const menu = (await nav(page).boundingBox())!;
      expect(days.y).toBeGreaterThanOrEqual(menu.y + menu.height);
      expect(days.y + days.height).toBeLessThanOrEqual(860);
    } else {
      expect(head.y + head.height).toBeLessThanOrEqual(days.y);
      expect(chart.y + chart.height).toBeLessThanOrEqual(days.y);
    }
    for (const name of ['Trade Log', 'Calendar', 'Journal', 'Reports', 'Funding', 'Settings', 'Dashboard']) {
      const target = nav(page).getByRole('button', { name, exact: true });
      await target.click();
      await expect(target).toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('main').getByRole('heading', { level: 1 }).first()).toBeVisible();
      const dock = await nav(page).boundingBox();
      if (width > 1040) {
        expect(dock!.y).toBeGreaterThanOrEqual(0);
        expect(dock!.y + dock!.height).toBeLessThan(95);
      } else {
        expect(dock!.y).toBeGreaterThan(760);
        expect(dock!.y + dock!.height).toBeLessThan(860);
      }
      expect(dock!.width).toBeLessThan(width);
      await expect.poll(() => page.locator('main').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
  }
});
