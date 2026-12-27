import { expect, test } from '@playwright/test';

test('全選可繼續勾選，鍵盤只看一個平台後關閉並回焦，跨頁仍是同一組帳戶', async ({ page }) => {
  await page.goto('/funding');
  const header = page.getByRole('banner');
  await header.getByRole('button', { name: 'Apex Trader Funding · Apex 50K #1', exact: true }).click();
  const menu = header.getByRole('group', { name: 'Switch account' });
  await menu.getByRole('button', { name: 'Select all visible (7)' }).click();
  await menu.getByRole('button', { name: /^Lucid 50K Eval/ }).click();
  await expect(header.getByRole('button', { name: '6 accounts selected' })).toBeVisible();
  await expect(menu.getByRole('button', { name: /visible accounts$/ })).toHaveCount(2);
  await menu.getByRole('button', { name: 'Only Topstep · 2 visible accounts' }).press('Enter');
  const two = header.getByRole('button', { name: '2 accounts selected' });
  await expect(menu).toBeHidden();
  await expect(two).toBeFocused();
  const rows = page.getByRole('main').getByRole('row');
  await expect(rows.filter({ hasText: 'Topstep 50K Combine' }).first()).toBeVisible();
  await expect(rows.filter({ hasText: 'Topstep 150K Express' }).first()).toBeVisible();
  await expect(rows.filter({ hasText: 'Apex' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Trade Log', exact: true }).click();
  await two.click();
  await expect(menu.getByRole('button', { name: /^Topstep/, pressed: true })).toHaveCount(2);
  await expect(menu.getByRole('button', { name: /^Apex/, pressed: false })).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(two).toBeFocused();
});

test.describe('窄螢幕觸控', () => {
  test.use({ viewport: { width: 320, height: 710 }, hasTouch: true });
  test('整個平台標題可點，繁中顯示數量，單帳戶捷徑仍可用', async ({ page }) => {
    await page.goto('/trades');
    const header = page.getByRole('banner');
    await header.getByRole('button', { name: 'ZH', exact: true }).tap();
    await header.getByRole('button', { name: /Apex 資助交易 · Apex 5萬 #1/ }).tap();
    const sheet = page.getByRole('dialog', { name: '切換帳戶' });
    const target = sheet.getByRole('button', { name: '只看 Topstep 顯示中的 2 戶' });
    await expect(target).toContainText('Topstep');
    expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await sheet.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await target.tap();
    await expect(sheet).toBeHidden();
    const two = header.getByRole('button', { name: '2 個帳戶已選取' });
    await expect(two).toBeFocused();
    await two.tap();
    await sheet.getByRole('button', { name: '只看 Topstep · Topstep 5萬考核' }).tap();
    await expect(header.getByRole('button', { name: 'Topstep · Topstep 5萬考核', exact: true })).toBeFocused();
  });
});

test('封存及刪除後依可見帳戶更新捷徑，已選取的封存帳戶保留在選單', async ({ page }) => {
  await page.goto('/settings');
  const header = page.getByRole('banner');
  const main = page.getByRole('main');
  const tile = main.getByRole('button', { name: /^Topstep 50K Combine/ });
  await tile.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archive', exact: true }).click();
  await header.getByRole('button', { name: 'Apex Trader Funding · Apex 50K #1', exact: true }).click();
  const menu = header.getByRole('group', { name: 'Switch account' });
  const target = menu.getByRole('button', { name: 'Only Topstep · 2 visible accounts' });
  const archive = menu.getByRole('button', { name: 'Show archived accounts (1)' });
  await expect(archive).toBeVisible();
  await expect(target).toHaveCount(0);
  await archive.click();
  await target.click();
  await header.getByRole('button', { name: '2 accounts selected' }).click();
  await archive.click();
  await expect(menu.getByRole('button', { name: /^Topstep 50K Combine.*Archived/, pressed: true })).toBeVisible();
  await target.click();
  await main.locator('summary[aria-label="Archived (1)"]').click();
  await tile.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('dialog', { name: 'Delete Account' }).getByRole('button', { name: 'Delete' }).click();
  await header.getByRole('button', { name: 'Topstep · Topstep 150K Express', exact: true }).click();
  await expect(menu.getByRole('button', { name: /^Topstep 150K Express/, pressed: true })).toBeVisible();
  await expect(target).toHaveCount(0);
  await expect(archive).toHaveCount(0);
});

test('同名平台保留可見的不同序號，依平台實際帳戶切換', async ({ page }) => {
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Rename platform Apex Trader Funding' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Platform name' }).fill('Topstep');
  await dialog.getByRole('button', { name: 'Save' }).click();
  const header = page.getByRole('banner');
  await header.getByRole('button', { name: 'Topstep · Apex 50K #1', exact: true }).click();
  await expect(header.getByRole('button', { name: 'Only Topstep (1) · 2 visible accounts' })).toContainText('Topstep (1)');
  await header.getByRole('button', { name: 'Only Topstep (2) · 2 visible accounts' }).click();
  await header.getByRole('button', { name: '2 accounts selected' }).click();
  await expect(header.getByRole('button', { name: /^Topstep/, pressed: true })).toHaveCount(2);
  await expect(header.getByRole('button', { name: /^Apex/, pressed: false })).toHaveCount(2);
});
