import { expect, test, type Locator, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date(2026, 9, 23, 12));
});

const dialog = (page: Page) => page.getByRole('dialog').first();
const button = (root: Locator | Page, name: string | RegExp) =>
  root.getByRole('button', { name, exact: typeof name === 'string' });

// 行動版聚焦畫面下緣時，瀏覽器可捲動表單。檢查欄位在表單內的座標，
// 表單邊界和固定的儲存按鈕則以視窗為準。
async function formPositions(root: Locator) {
  const snapshot = async () => root.evaluate(el => {
    const panel = el.getBoundingClientRect();
    const result: Record<string, number[]> = { dialog: [panel.x, panel.y, panel.width, panel.height] };
    for (const item of el.querySelectorAll<HTMLElement>('input:not([type=checkbox]), textarea, [role=combobox], button[aria-label="Save"], button[aria-label$=" quantity"]')) {
      const box = item.getBoundingClientRect();
      if (!box.width) continue;
      const label = item.dataset.tradeField || item.getAttribute('aria-label') || item.tagName;
      const y = box.y + (label === 'Save' ? 0 : el.scrollTop);
      result[label] = [box.x, y, box.width, box.height];
    }
    return result;
  });
  const original = await snapshot();
  return async () => {
    const current = await snapshot();
    for (const [field, values] of Object.entries(original)) {
      for (const [axis, value] of values.entries()) {
        expect(Math.abs(current[field][axis] - value), field + ' ' + values + ' → ' + current[field]).toBeLessThanOrEqual(1);
      }
    }
    expect(await root.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  };
}

for (const [width, height] of [[1366, 920], [768, 850], [390, 844], [320, 700]]) {
  test(`${width}px 商品搜尋、淨額試算、調整口數和跨夜確認不移動交易欄位`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/trades');
    await button(page, width <= 640 ? 'Add trade' : '+ Add Trade').click();
    const box = dialog(page);
    await expect(box.locator('[data-trade-field=symbol]')).toBeVisible();
    await expect(box.getByRole('spinbutton')).toHaveCount(3);
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    let stable = await formPositions(box);
    const field = (key: string) => box.locator(`[data-trade-field="${key}"]`);
    await field('symbol').fill('ZZZ');
    await expect(page.getByText(/No matching symbol/)).toBeVisible();
    await stable();
    await field('symbol').fill('NQ');
    await stable();
    await field('symbol').press('Enter');
    await stable();
    await field('entry').fill('100.75');
    await field('exit').fill('110.25');
    await stable();
    await button(box, 'Adjust net P&L and fees').click();
    stable = await formPositions(box);
    await field('charges').fill('4.28');
    await expect(box.getByText('+$185.72', { exact: true })).toBeVisible();
    await stable();
    await field('qty').fill('9999');
    const increase = button(box, 'Increase quantity');
    await increase.click();
    await expect(field('qty')).toHaveValue('10000');
    await stable();
    await increase.click();
    await expect(field('qty')).toHaveValue('10001');
    await stable();
    await field('qty').fill('2147483647');
    await expect(increase).toBeDisabled();
    await expect(box.getByText('2147483647', { exact: true })).toBeVisible();
    await stable();
    await field('qty').fill('50');
    await stable();
    await field('pnl').fill('8000.12');
    await expect(box.getByText('+$8,000.12', { exact: true })).toBeVisible();
    await stable();
    await button(box, 'Time').click();
    stable = await formPositions(box);
    await field('entryTime').fill('22:10');
    await field('exitTime').fill('01:30');
    await stable();
    await box.getByRole('checkbox', { name: /Closed next day/ }).check();
    await stable();
  });

  test(`${width}px 帳本金額、錯誤、費用與出金共用欄寬，金額不截斷`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/funding');
    await button(page, width <= 640 ? 'Add Transaction' : '+ Add Transaction').click();
    const box = dialog(page);
    const amount = box.getByRole('spinbutton');
    await expect(amount).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const stable = await formPositions(box);
    for (const value of ['12', '1000000', '1000001', '999999.99']) {
      await amount.fill(value);
      await expect(amount).toHaveAttribute('aria-invalid', String(value === '1000001'));
      await stable();
    }
    await box.getByRole('combobox', { name: 'Type' }).click();
    await page.locator('[role=option][data-value=payout]').click();
    const value = box.locator('output');
    await expect(value).toHaveText('+$999,999.99');
    await stable();
    expect(await value.evaluate(el => el.getBoundingClientRect().right - el.parentElement!.getBoundingClientRect().right)).toBeLessThanOrEqual(1);
  });
}
