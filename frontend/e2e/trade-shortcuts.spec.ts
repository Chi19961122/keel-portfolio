import { chooseOption } from './chooseOption';
import { expect, test } from '@playwright/test';

test('手機收合後可逐一移除條件，保留商品、搜尋與可見焦點', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 735 });
  await page.goto('/trades');
  const main = page.getByRole('main');
  const toggle = main.getByRole('button', { name: 'Filters & sort' });
  const search = main.getByRole('searchbox');
  const symbol = main.getByRole('combobox', { name: 'Exact symbol' });
  await search.fill('nq');
  await chooseOption(symbol, 'MNQ');
  await toggle.click();
  await main.getByRole('button', { name: 'Long', exact: true }).click();
  await main.getByRole('group', { name: 'Source', exact: true }).getByRole('button', { name: 'Manual' }).click();
  await main.getByRole('button', { name: 'Today', exact: true }).click();
  await chooseOption(main.getByLabel('Sort by'), 'pnl-desc');
  await toggle.click();
  await expect(toggle).toHaveText('4');
  const side = main.getByRole('button', { name: 'Clear Side · Long' });
  const tag = main.getByRole('button', { name: 'Clear Source · Manual' });
  const date = main.getByRole('button', { name: /^Clear Date range · / });
  const sort = main.getByRole('button', { name: 'Clear Sort by · P&L ↓' });
  await expect(date).toHaveText(/^\d{4}-\d{2}-\d{2}$/);
  expect(await main.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await tag.click();
  await expect(tag).toHaveCount(0);
  await expect(date).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(sort).toBeFocused();
  await expect(toggle).toHaveText('2');
  await page.keyboard.press('Space');
  await expect(side).toBeFocused();
  await side.click();
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toHaveText('');
  await expect(symbol).toHaveAttribute('value', 'MNQ');
  await expect(search).toHaveValue('nq');
  await expect(main.getByRole('listitem').first()).toContainText('MNQ');
  await toggle.click();
  await expect(main.getByLabel('Sort by')).toHaveAttribute('value', '');
  await expect(main.getByRole('group', { name: 'Strategies', exact: true }).getByRole('button', { name: 'All strategies' }))
    .toHaveAttribute('aria-pressed', 'true');
});

for (const width of [1280, 390]) {
  test(`點交易上的標籤直接查詢、重按取消，保留排序及其他篩選 · ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/trades');
    const main = page.getByRole('main');
    const mobile = width === 390;
    const toggle = main.getByRole('button', { name: 'Filters & sort' });
    const order = main.getByRole('columnheader', { name: 'P&L' });
    if (mobile) {
      await toggle.click();
      await chooseOption(main.getByLabel('Sort by'), 'pnl-asc');
      await toggle.click();
    } else {
      await order.getByRole('button').click();
    }
    const symbol = main.getByRole('combobox', { name: 'Exact symbol' });
    await chooseOption(symbol, 'MNQ');
    const results = main.getByRole('region', { name: /Showing/ });
    const rows = mobile ? results.getByRole('listitem') : results.locator('tbody tr');
    const chip = rows.first().getByRole('button', { name: /^Filter by strategy / }).first();
    await expect(chip).toBeVisible();
    const count = await rows.count();
    const tag = (await chip.innerText()).trim();
    await chip.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(chip).toBeFocused();
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(await rows.count()).toBeLessThan(count);
    await expect(rows.filter({ hasNot: page.getByRole('button', { name: 'Filter by strategy ' + tag, exact: true }) })).toHaveCount(0);
    if (mobile) {
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(main.getByRole('button', { name: 'Clear Strategies · ' + tag })).toBeVisible();
    }
    await page.keyboard.press('Space');
    await expect(chip).toHaveAttribute('aria-pressed', 'false');
    await expect(rows).toHaveCount(count);
    await expect(symbol).toHaveAttribute('value', 'MNQ');
    if (mobile) await expect(main.getByRole('button', { name: 'Clear Sort by · P&L ↑' })).toBeVisible();
    else await expect(order).toHaveAttribute('aria-sort', 'ascending');
    await rows.first().getByRole('button', { name: 'Edit trade' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });
}

test('窄螢幕可切換同筆交易的長短標籤，保留原文與其他條件', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/trades');
  const main = page.getByRole('main');
  const tag = 'Trend'.repeat(16);
  const csv = 'Date,Symbol,Side,Entry,Exit,Qty,Tags\n2025-07-03,NQ,Long,100,110,1,review;' + tag;
  await main.locator('input[accept*="csv"]').setInputFiles({
    name: 'tags.csv', mimeType: 'text/csv', buffer: Buffer.from(csv),
  });
  const dialog = page.getByRole('dialog', { name: 'Review CSV import' });
  await dialog.getByRole('button', { name: 'Import 1 trade', exact: true }).click();
  await expect(dialog).toBeHidden();
  const symbol = main.getByRole('combobox', { name: 'Exact symbol' });
  await chooseOption(symbol, 'NQ');
  const card = main.getByRole('listitem').filter({ hasText: tag });
  const long = card.getByRole('button', { name: 'Filter by strategy ' + tag });
  await long.click();
  await expect(long).toHaveAttribute('aria-pressed', 'true');
  const remove = main.getByRole('button', { name: 'Clear Strategies · ' + tag });
  await expect(remove).toHaveText(tag);
  for (const item of [main, card, long, remove]) {
    expect(await item.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
  await card.getByRole('button', { name: 'Filter by strategy review' }).click();
  await expect(remove).toHaveCount(0);
  await expect(long).toHaveAttribute('aria-pressed', 'false');
  await main.getByRole('button', { name: 'Clear Strategies · review' }).click();
  await expect(symbol).toHaveAttribute('value', 'NQ');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('交易日誌可從首頁直達末頁，換成卡片也能回首頁，從末頁篩選時焦點不遺失', async ({ page }) => {
  await page.goto('/trades');
  const main = page.getByRole('main');
  await main.getByRole('button', { name: '10', exact: true }).click();
  const first = main.getByRole('button', { name: 'First page' });
  const last = main.getByRole('button', { name: 'Last page' });
  await expect(first).toBeDisabled();
  await last.click();
  const end = main.getByRole('region', { name: 'Showing 21–24 of 24' });
  await expect(end).toBeFocused();
  await expect(last).toBeDisabled();
  await page.setViewportSize({ width: 320, height: 735 });
  await expect(end.getByRole('listitem')).toHaveCount(4);
  await first.click();
  await expect(main.getByRole('region', { name: 'Showing 1–10 of 24' })).toBeFocused();
  expect(await main.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await last.press('Enter');
  await end.getByRole('button', { name: /^Filter by strategy / }).first().click();
  await expect(main.getByRole('region', { name: /^Showing 1–/ })).toBeFocused();
  await expect(main.getByRole('button', { name: /^Clear Strategies · / })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
