import { chooseOption } from './chooseOption';
import { expect, test } from '@playwright/test';

test('離線切換到尚未載入的帳戶時，五個分頁不會誤報零筆或空月曆，上線後自動恢復', async ({ page }) => {
  await page.goto('/trades', { waitUntil: 'domcontentloaded' });
  const main = page.getByRole('main');
  const nav = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(main.getByRole('row').nth(1)).toBeVisible();
  // 只觸發連線狀態，mock 模式的頁面模組仍由測試伺服器提供。
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await nav('Apex Trader Funding · Apex 50K #1').click();
  await nav('Select all visible (7)').click();
  await page.keyboard.press('Escape');
  for (const label of ['Trade Log', 'Dashboard', 'Calendar', 'Funding', 'Reports']) {
    await nav(label).click();
    await expect(main.getByRole('status')).toContainText(/Offline.*reconnect/);
    await expect(main).not.toContainText(/0 entries|0 trades|\$0\.00|No data yet|No trades/);
    await expect(main.getByRole('table')).toHaveCount(0);
    await expect(main.getByRole('button', { name: /no trades/ })).toHaveCount(0);
  }
  await nav('Funding').click();
  await nav('ZH').click();
  await expect(main.getByRole('status')).toContainText('離線');
  await nav('EN').click();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(main.getByRole('button', { name: '+ Add Transaction', exact: true })).toBeVisible();
  await nav('Trade Log').click();
  await expect(main.getByRole('row').nth(1)).toBeVisible();
  await expect(main.getByRole('button', { name: 'Next page' })).toBeEnabled();
});

test('離線開啟匯入與已有預覽後斷線都不會誤送，復線查重後仍需使用者確認', async ({ page }) => {
  await page.goto('/settings', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Trade data import & export' }).click();
  const connection = async (event: 'online' | 'offline') => page.evaluate((e) => window.dispatchEvent(new Event(e)), event);
  const file = () => page.locator('input[type=file][accept*="csv"]').setInputFiles({
    name: 'offline.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Date,Symbol,Side,Entry,Exit,Qty\n2024-02-22,NQ,Long,100,110,1'),
  });
  const dialog = page.getByRole('dialog');
  const send = dialog.getByRole('button', { name: 'Import 1 trade', exact: true });
  const offline = dialog.getByRole('status').filter({ hasText: 'Offline' });
  await connection('offline');
  await file();
  await expect(offline).toBeVisible();
  await expect(send).toBeDisabled();
  await expect(dialog.getByText(/possible duplicate/)).toHaveCount(0);
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await connection('online');
  await expect(send).toBeEnabled();
  await connection('offline');
  await expect(offline).toBeVisible();
  await expect(send).toBeDisabled();
  await connection('online');
  await expect(send).toBeEnabled();
  await send.click();
  await expect(dialog).toBeHidden();
  await connection('offline');
  await file();
  await expect(offline).toBeVisible();
  await connection('online');
  await expect(dialog.getByText(/1 possible duplicate/)).toBeVisible();
  await expect(dialog.getByRole('checkbox')).not.toBeChecked();
  await expect(dialog.getByRole('button', { name: 'Import 0 trades' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Trade Log', exact: true }).click();
  await chooseOption(page.getByRole('combobox', { name: 'Exact symbol' }), 'NQ');
  await expect(page.getByText('1 trade', { exact: true })).toBeVisible();
});

test('筆記、每日總結和週報分辨離線等待與真的空白，復線才允許編輯', async ({ page }) => {
  await page.goto('/trades', { waitUntil: 'domcontentloaded' });
  const dialog = page.getByRole('dialog');
  const write = dialog.locator('[contenteditable="true"]');
  const journal = page.getByRole('button', { name: 'Open journal', exact: true }).first();
  const connection = async (event: 'online' | 'offline') => page.evaluate((e) => window.dispatchEvent(new Event(e)), event);
  await expect(journal).toBeVisible();
  await connection('offline');
  await journal.click();
  await expect(dialog.getByRole('status').filter({ hasText: /Offline.*Trade journals/ })).toBeVisible();
  await expect(write).toHaveCount(0);
  await connection('online');
  await expect(write).toBeVisible();
  await page.keyboard.press('Escape');
  await connection('offline');
  // 已有快取仍需等伺服器回覆，否則可能拿上次筆記覆蓋別處剛更新的版本。
  await journal.click();
  await expect(dialog.getByRole('status').filter({ hasText: /Offline.*Trade journals/ })).toBeVisible();
  await expect(write).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Reports', exact: true }).click();
  const review = page.getByRole('region', { name: 'Weekly Review' });
  await expect(review).toContainText(/Offline.*Trade journals/);
  await expect(review.getByRole('button', { name: 'Copy Markdown' })).toHaveCount(0);
  await expect(review.getByRole('button', { name: /^(Write next|Review latest) journal/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Journal', exact: true }).click();
  await page.getByRole('button', { name: /Write daily summary/ }).first().click();
  await expect(dialog.getByRole('status').filter({ hasText: /Offline.*Daily summaries/ })).toBeVisible();
  await expect(write).toHaveCount(0);
  await connection('online');
  await expect(write).toBeVisible();
  await write.fill('Ready after reconnect');
  await expect(dialog.getByText('Saved', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Ready after reconnect').first()).toBeVisible();
});

test('從帳本離線切到報表，尚未取得交易時顯示等待，復線後才產生圖表', async ({ page }) => {
  await page.goto('/funding', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('main').getByRole('button', { name: '+ Add Transaction' })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.getByRole('button', { name: 'Reports', exact: true }).click();
  await expect(page.getByRole('main').getByRole('status')).toContainText(/Offline.*Trades/);
  const distribution = page.getByRole('region', { name: 'R-Multiple Distribution' });
  await expect(distribution).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(distribution).toBeVisible();
});

test('已有交易時離線切到報表與新增交易，未取得均虧與合約規格時提示等待', async ({ page }) => {
  await page.goto('/journal', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: /Write daily summary/ }).first()).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.getByRole('button', { name: 'Reports', exact: true }).click();
  const distribution = page.getByRole('region', { name: 'R-Multiple Distribution' });
  await expect(distribution).toContainText(/Offline.*Average loss/);
  await page.getByRole('button', { name: 'Trade Log', exact: true }).click();
  await page.getByRole('button', { name: '+ Add Trade', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(/Offline.*Contract specifications/);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await dialog.getByRole('combobox', { name: /Search symbol/ }).click();
  await expect(page.getByRole('option', { name: 'NQ', exact: true })).toBeVisible();
  await expect(dialog).not.toContainText('Offline');
});
