import { chooseInstrument } from './tradeEntry';
import { chooseOption } from './chooseOption';
import { expect, test, type Page } from '@playwright/test';

async function addNq(page: Page, exit = '110') {
  await page.getByRole('button', { name: '+ Add Trade', exact: true }).click();
  const form = page.getByRole('dialog');
  await chooseInstrument(form, 'NQ');
  await form.getByRole('spinbutton', { name: 'Entry', exact: true }).fill('100');
  await form.getByRole('spinbutton', { name: 'Exit', exact: true }).fill(exit);
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(form).toBeHidden();
}

test('交易存好後不符目前商品，可定位並還原，保留關鍵字且手機不需橫捲', async ({ page }) => {
  await page.goto('/trades');
  const main = page.getByRole('main');
  const symbol = main.getByRole('combobox', { name: 'Exact symbol' });
  const search = main.getByRole('searchbox');
  await search.fill('nq');
  await chooseOption(symbol, 'MNQ');
  await addNq(page);
  const receipt = main.getByRole('status').filter({ hasText: 'Trade saved' });
  await expect(receipt).toContainText('NQ');
  await expect(receipt).toContainText('+$195.72');
  await expect(receipt).toContainText('Hidden by filters');
  await expect(symbol).toHaveAttribute('value', 'MNQ');
  await page.setViewportSize({ width: 320, height: 712 });
  await main.getByRole('button', { name: 'Clear filters and show' }).click();
  const card = main.getByRole('listitem').filter({ hasText: '+$195.72' });
  await expect(card.getByRole('button', { name: 'Edit trade' })).toBeFocused();
  await expect(card).toBeInViewport();
  await card.getByRole('button', { name: 'Restore previous view' }).click();
  await expect(symbol).toHaveAttribute('value', 'MNQ');
  await expect(search).toHaveValue('nq');
  await expect(card).toHaveCount(0);
  expect(await main.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
});

test('交易依損益排序時可定位其他頁，回原頁後仍用同一排序', async ({ page }) => {
  await page.goto('/trades');
  const main = page.getByRole('main');
  await main.getByRole('button', { name: '10', exact: true }).click();
  await main.getByRole('columnheader', { name: /P&L/ }).getByRole('button').click();
  const first = main.getByRole('region', { name: /Showing 1–10/ });
  await expect(first).toBeVisible();
  await addNq(page, '5100');
  const receipt = main.getByRole('status').filter({ hasText: 'Trade saved' });
  await expect(receipt).toContainText('+$99,995.72');
  await expect(first).toBeVisible();
  await main.getByRole('button', { name: /Go to page [2-9]/ }).click();
  const row = main.getByRole('row').filter({ hasText: '+$99,995.72' });
  await expect(row.getByRole('button', { name: 'Edit trade' })).toBeFocused();
  await expect(first).not.toBeVisible();
  await row.getByRole('button', { name: 'Restore previous view' }).click();
  await expect(first).toBeVisible();
  await expect(main.getByRole('columnheader', { name: /P&L/ })).toContainText('▲');
  await expect(row).toHaveCount(0);
});

test('把交易搬到未選帳戶，並隨商品變更而受篩選隱藏，定位後可完整還原', async ({ page }) => {
  await page.goto('/trades');
  const main = page.getByRole('main');
  await main.getByRole('button', { name: '10', exact: true }).click();
  await main.getByRole('columnheader', { name: /P&L/ }).getByRole('button').click();
  await addNq(page);
  const exact = main.getByRole('combobox', { name: 'Exact symbol' });
  await chooseOption(exact, 'NQ');
  await main.getByRole('searchbox').fill('nq');
  const row = main.getByRole('row').filter({ hasText: '+$195.72' });
  await row.getByRole('button', { name: 'Edit trade' }).click();
  const form = page.getByRole('dialog');
  await form.getByRole('combobox', { name: 'Account', exact: true }).click();
  await page.getByRole('option', { name: /Lucid 50K Eval/ }).click();
  await chooseInstrument(form, 'MNQ');
  await form.getByRole('spinbutton', { name: 'Exit', exact: true }).fill('51000');
  await form.getByRole('button', { name: 'Recalculate', exact: true }).click();
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  const notice = main.getByRole('status').filter({ hasText: 'Trade saved' });
  await expect(notice).toContainText('Account not selected');
  await expect(notice).toContainText('Hidden by filters');
  await expect(notice).toContainText('MNQ');
  await main.getByRole('button', { name: 'Include account and clear filters' }).click();
  const located = main.getByRole('row').filter({ has: page.getByRole('button', { name: 'Restore previous view' }) });
  await expect(located).toContainText('Lucid 50K Eval');
  await expect(located.getByRole('button', { name: 'Edit trade' })).toBeFocused();
  await expect(main.getByRole('region', { name: /Showing 1–10/ })).not.toBeVisible();
  await located.getByRole('button', { name: 'Restore previous view' }).click();
  await expect(exact).toHaveAttribute('value', 'NQ');
  await expect(main.getByRole('searchbox')).toHaveValue('nq');
  await expect(main.getByRole('searchbox')).toBeFocused();
  await expect(main.getByText('Lucid 50K Eval', { exact: false })).toHaveCount(0);
});
