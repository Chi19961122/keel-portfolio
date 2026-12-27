import { chooseInstrument } from './tradeEntry';
import { expect, test } from '@playwright/test';

test('今日待寫提醒在小手機到桌面都可操作，儲存後同步更新並保留原頁', async ({ page }) => {
  // 固定在月底第 31 天，排除 mock 種子資料每月 1–30 日的隨機交易。
  await page.clock.setFixedTime(new Date(2026, 11, 31, 12, 0));
  await page.goto('/trades', { waitUntil: 'domcontentloaded' });
  const nav = (name: string) => page.getByRole('button', { name, exact: true });
  const bell = page.getByRole('button', { name: /today.*journal|journal entry for today/i });
  await expect(nav('+ Add Trade')).toBeVisible();
  await expect(bell).toHaveCount(0);
  for (const price of ['110', '112']) {
    await nav('+ Add Trade').click();
    const form = page.getByRole('dialog', { name: 'Add Trade' });
    await chooseInstrument(form, 'NQ');
    await form.getByRole('spinbutton', { name: 'Entry', exact: true }).fill('100');
    await form.getByRole('spinbutton', { name: 'Exit', exact: true }).fill(price);
    await form.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(form).toHaveCount(0);
  }
  await expect(bell).toHaveText('2');
  await nav('Funding').click();
  for (const width of [1440, 1024, 901, 768, 640, 480, 414, 400, 375, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(bell).toBeInViewport({ ratio: 1 });
    await expect(nav('ZH')).toBeInViewport({ ratio: 1 });
    await expect.poll(() => page.locator('header').first().evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    expect(await bell.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    })).toBe(true);
  }
  await nav('ZH').click();
  await expect(page.getByRole('button', { name: /今天.*2.*筆記/ })).toBeInViewport();
  await nav('EN').click();
  await bell.click();
  const editor = page.getByRole('main').locator('[contenteditable="true"]');
  await editor.fill('First reflection');
  await expect(bell).toHaveText('1');
  await nav('Back').click();
  await expect(page).toHaveURL(/\/funding$/);
  await bell.click();
  await expect(editor).toBeEmpty();
  await editor.fill('Second reflection');
  await expect(bell).toHaveCount(0);
  await nav('Back').click();
  await expect(page).toHaveURL(/\/funding$/);
  await expect(nav('Add Transaction')).toBeInViewport();
});
