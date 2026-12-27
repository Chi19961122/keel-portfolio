import { expect, test } from '@playwright/test';

test('首次進入未下載分頁遇到斷線，復線自動顯示，快取後離線仍可操作', async ({ page, context }) => {
  // 固定在閒置下載前斷線，不讓慢機器先把下一頁和帳目表單下載完。
  await page.addInitScript(() => { window.requestIdleCallback = () => 1; });
  await page.goto('/trades', { waitUntil: 'domcontentloaded' });
  const main = page.getByRole('main');
  const nav = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(main.getByRole('row').nth(1)).toBeVisible();
  await context.setOffline(true);
  await nav('Funding').click();
  await expect(main.getByRole('status')).toContainText(/Offline.*screen/);
  await context.setOffline(false);
  await expect(nav('+ Add Transaction')).toBeVisible();
  await nav('Trade Log').click();
  await context.setOffline(true);
  await nav('Funding').click();
  await expect(nav('+ Add Transaction')).toBeVisible();
  await nav('+ Add Transaction').click();
  const form = page.getByRole('dialog');
  await expect(form.getByRole('status')).toContainText(/Offline.*screen/);
  await page.keyboard.press('Escape');
  await expect(form).toHaveCount(0);
  await expect(nav('+ Add Transaction')).toBeFocused();
  await context.setOffline(false);
  await expect(form).toHaveCount(0);
  await nav('+ Add Transaction').click();
  await expect(page.getByRole('dialog', { name: 'Add Transaction' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(nav('+ Add Transaction')).toBeFocused();
});

test('表單程式下載失敗可關閉，也能重新載入同一頁後正確打開', async ({ page }) => {
  await page.route('**/pages/tradeLog/AddEditTradeModal.tsx*', (r) => r.abort(), { times: 1 });
  await page.goto('/trades', { waitUntil: 'domcontentloaded' });
  const trigger = page.getByRole('button', { name: '+ Add Trade', exact: true });
  const form = page.getByRole('dialog');
  await trigger.click();
  await expect(form.getByRole('alert')).toContainText(/reload/i);
  await expect(form.getByRole('button', { name: 'Retry' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await form.getByRole('button', { name: 'Reload page' }).click();
  await expect(page).toHaveURL(/\/trades$/);
  await trigger.click();
  await expect(page.getByRole('dialog', { name: 'Add Trade' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('首頁先準備交易，再載入導覽程式，不會建立草稿或改變網址', async ({ page }) => {
  const files: string[] = [];
  page.on('request', request => {
    const name = new URL(request.url()).pathname.split('/').pop();
    if (name) files.push(name);
  });
  await page.goto('/');
  await expect(page.locator('[data-sol-dial] canvas')).toBeVisible();
  await expect.poll(() => files.includes('TradeLog.tsx')).toBe(true);
  await expect.poll(() => files.includes('AddEditTradeModal.tsx')).toBe(true);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(() => files.includes('Reports.tsx')).toBe(true);
  for (const name of ['Reports', 'CalendarPage', 'JournalFeedPage', 'FundingPage', 'Settings']) {
    expect(files.indexOf(name + '.tsx')).toBeGreaterThan(files.indexOf('AddEditTradeModal.tsx'));
  }
  expect(files).not.toContain('TransactionModal.tsx');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
  const add = page.getByRole('button', { name: /^Add trade for / });
  const date = (await add.getAttribute('aria-label'))!.replace(/^Add trade for /, '');
  await add.click();
  const direct = page.getByRole('dialog', { name: 'Add Trade' });
  await expect(direct.getByRole('button', { name: 'Date · ' + date })).toBeVisible();
  await expect(direct.locator('[data-trade-field=entry]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(direct).toBeHidden();
  const trade = page.getByRole('button', { name: 'Trade Log', exact: true });
  await trade.click();
  await expect(page.getByRole('row').nth(1)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/trades$/);
  await page.getByRole('button', { name: '+ Add Trade', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Add Trade' })).toBeVisible();
  expect(files.filter(f => f === 'TradeLog.tsx')).toHaveLength(1);
  expect(files.filter(f => f === 'AddEditTradeModal.tsx')).toHaveLength(1);
});

test('從帳本直入只準備相關工具及輕量分頁，開帳目時不重抓表單', async ({ page }) => {
  const files: string[] = [];
  page.on('request', request => files.push(new URL(request.url()).pathname));
  await page.goto('/funding');
  const formLoads = () => files.filter(path => path.endsWith('/TransactionModal.tsx')).length;
  await expect.poll(formLoads).toBe(1);
  await expect.poll(() => files.some(path => path.endsWith('/CalendarPage.tsx'))).toBe(true);
  expect(files.some(path => /\/(Dashboard|Reports)\.tsx$/.test(path))).toBe(false);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: '+ Add Transaction' }).click();
  await expect(page.getByRole('dialog', { name: 'Add Transaction' })).toBeVisible();
  expect(formLoads()).toBe(1);
});

test('節省流量模式維持按需載入，滑過圖示不會下載分頁', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true } }));
  const files: string[] = [];
  page.on('request', request => files.push(new URL(request.url()).pathname));
  await page.goto('/trades');
  await expect(page.getByRole('row').nth(1)).toBeVisible();
  const funding = page.getByRole('button', { name: 'Funding', exact: true });
  await funding.hover();
  await page.waitForTimeout(650);
  expect(files.some(path => /\/(FundingPage|AddEditTradeModal)\.tsx$/.test(path))).toBe(false);
  await funding.click();
  await expect(page.getByRole('button', { name: '+ Add Transaction' })).toBeVisible();
});

test('忙碌時也能操作日輪並捲到圖表，整頁筆記返回仍對準同筆近期交易', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 22, 12));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // 模擬主執行緒一直沒有空檔，使用者先捲動。只擋閒置通知，保留真實排版與繪圖。
  await page.addInitScript(() => {
    window.requestIdleCallback = () => 1;
    window.cancelIdleCallback = () => {};
  });
  await page.goto('/');
  const main = page.getByRole('main');
  await expect(main.getByRole('textbox', { name: 'Daily notes' })).toBeEditable();
  const paper = main.locator('[data-sol-dial] canvas');
  await expect.poll(() => paper.evaluate((canvas: HTMLCanvasElement) => canvas.width)).toBeGreaterThanOrEqual(900);
  await expect(main.locator('.recharts-reference-dot circle').first()).toBeVisible();
  await page.evaluate(() => window.scrollBy(0, 500));
  await expect(main.getByRole('region', { name: 'Equity Curve' })).toBeVisible();
  const recent = main.getByRole('region', { name: 'Recent Trades' });
  const notes = recent.getByRole('button', { name: 'Open journal' }).last();
  await notes.focus();
  const top = await page.evaluate(() => window.scrollY);
  await notes.press('Enter');
  await page.getByRole('button', { name: 'Open full page' }).click();
  await main.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(notes).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(top);
});
