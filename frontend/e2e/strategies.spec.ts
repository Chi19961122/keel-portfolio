import { expect, test } from '@playwright/test';
import { chooseOption } from './chooseOption';
import { chooseInstrument } from './tradeEntry';

test('策略和市場事件可獨立儲存，切換語言後仍以相同鍵值編輯', async ({ page }) => {
  await page.goto('/trades');
  const main = page.getByRole('main');
  await page.getByRole('button', { name: '+ Add Trade', exact: true }).click();
  const form = page.getByRole('dialog');
  await chooseInstrument(form, 'NQ');
  await form.getByRole('spinbutton', { name: 'Entry', exact: true }).fill('100');
  await form.getByRole('spinbutton', { name: 'Exit', exact: true }).fill('110');
  const strategy = form.getByRole('combobox', { name: 'Strategy', exact: true });
  const event = form.getByRole('combobox', { name: 'Market events' });
  await expect(strategy).toHaveAccessibleDescription('No strategy');
  await expect(event).toHaveAccessibleDescription('No event');
  await chooseOption(strategy, 'retest');
  await chooseOption(event, 'earnings');
  await expect(strategy).toHaveAccessibleDescription('Retest');
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(form).toBeHidden();
  const row = main.getByRole('row').filter({ hasText: '+$195.72' }).first();
  await expect(row).toContainText('Retest');
  await expect(row).toContainText('Earnings');
  await page.locator('header button[class*="langBtn"]').click();
  await expect(row).toContainText('回測');
  await expect(row).toContainText('財報');
  await row.getByRole('button', { name: '編輯交易' }).click();
  await expect(form.getByRole('combobox', { name: '交易策略' })).toHaveAttribute('value', 'retest');
  await expect(form.getByRole('combobox', { name: '市場事件' })).toHaveAttribute('value', 'earnings');
});
for (const width of [320, 390, 1280]) {
  test(`較長的策略、兩個事件可完整閱讀且不推移儲存鍵 · ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    await page.goto('/trades');
    await page.getByRole('button', { name: width <= 640 ? 'Add trade' : '+ Add Trade', exact: true }).click();
    const form = page.getByRole('dialog');
    const strategy = form.getByRole('combobox', { name: 'Strategy', exact: true });
    const event = form.getByRole('combobox', { name: 'Market events' });
    const save = form.getByRole('button', { name: 'Save', exact: true });
    await save.waitFor();
    await page.evaluate(() => document.fonts.ready);
    await strategy.click({ trial: true });
    const position = await save.boundingBox();
    await chooseOption(strategy, 'false-breakout');
    await chooseOption(event, 'news+earnings');
    await expect(strategy).toHaveText('False breakout');
    await expect(event).toHaveText('News · Earnings');
    for (const el of [strategy, event]) {
      const text = el.locator('span');
      expect(await text.evaluate(node => node.scrollWidth <= node.clientWidth + 1
        && node.scrollHeight <= node.clientHeight + 1 && node.clientHeight > 0)).toBe(true);
    }
    expect(await save.boundingBox()).toEqual(position);
  });
}
test('市場事件和來源有獨立的篩選及報表，切換語言仍保留條件', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/trades');
  const main = page.getByRole('main');
  const news = main.getByRole('button', { name: 'Filter by market event News', exact: true });
  await news.first().click();
  await expect(main.getByRole('button', { name: 'Clear Market events · News' })).toBeVisible();
  await page.locator('header button[class*="langBtn"]').click();
  await main.getByRole('button', { name: 'Clear Market events · News' }).waitFor({ state: 'hidden' });
  const source = main.getByRole('group', { name: '來源', exact: true });
  await main.locator('button[aria-controls="trade-filters"]').click();
  await expect(source.getByRole('button')).toHaveCount(1);
  const strategies = main.getByRole('group', { name: '交易策略', exact: true });
  await expect(strategies).not.toContainText(/消息|手動|財報/);
  await expect(main.getByRole('group', { name: '市場事件', exact: true })
    .getByRole('button', { pressed: true })).toHaveCount(1);
  await source.getByRole('button').click();
  await expect(main.getByRole('button', { name: /依來源/ }).first()).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/reports');
  const setupRows = main.getByRole('rowgroup', { name: '交易策略' });
  await expect(setupRows).toBeVisible();
  await expect(setupRows).not.toContainText(/消息|手動|財報/);
  await expect(main.getByRole('rowgroup', { name: '市場事件' })).toContainText('消息');
  await expect(main.getByRole('rowgroup', { name: '來源' })).toContainText('手動');
});
test('手機新增交易還原策略與市場事件後直接關閉，確有修改時保留提醒', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 760 });
  await page.goto('/trades');
  await page.getByRole('button', { name: 'Add trade', exact: true }).click();
  const form = page.getByRole('dialog').first();
  const strategy = form.getByRole('combobox', { name: 'Strategy', exact: true });
  const market = form.getByRole('combobox', { name: 'Market events' });
  await chooseOption(strategy, 'false-breakout');
  await chooseOption(market, 'news+earnings');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await chooseOption(strategy, '');
  await chooseOption(market, '');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
