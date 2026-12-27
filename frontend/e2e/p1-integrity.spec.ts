import { chooseInstrument } from './tradeEntry';
import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('全資料備份包含所有帳戶流水、逐筆筆記和沒有交易的當日總結', async ({ page }) => {
  await page.goto('/day/2026-01-02');
  await page.getByRole('button', { name: /write daily summary/i }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Calm', exact: true }).click();
  await dialog.locator('[contenteditable="true"]').fill('A quiet day with no trades.');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Full Data Export', exact: true }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export all data', exact: true }).click();
  const file = await downloading;
  const backup = JSON.parse(await readFile(await file.path(), 'utf8'));
  expect(backup.transactions).toHaveLength(15);
  expect(backup.trades.length).toBeGreaterThan(0);
  expect(backup.dailySummaries).toEqual([expect.objectContaining({
    entryDate: '2026-01-02', mood: 'Calm', notes: 'A quiet day with no trades.',
  })]);
  expect(backup.formatVersion).toBeGreaterThan(1);
  expect(backup.counts).toMatchObject({ transactions: 15, trades: backup.trades.length, dailySummaries: 1, journals: 0 });
});

for (const width of [1280, 375]) {
  test(`交易表單在 ${width}px 拒收小數口數，保留一跳報價與手續費`, async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Trade Log', exact: true }).click();
    await page.setViewportSize({ width, height: 812 });
    await page.getByRole('button', { name: /^(?:\+ )?Add trade$/i }).click();
    const dialog = page.getByRole('dialog');
    const input = dialog.locator('input[type="number"]');
    await chooseInstrument(dialog, '6E');
    await input.nth(0).fill('1.10000');
    await input.nth(1).fill('1.10005');
    const save = dialog.getByRole('button', { name: 'Save', exact: true });
    for (const qty of ['1.5', '0', '-2', '']) {
      await input.nth(2).fill(qty);
      await expect(save).toHaveAttribute('aria-disabled', 'true');
      await expect(dialog.getByText(/positive whole number/)).toBeVisible();
    }
    await input.nth(2).fill('1');
    await expect(dialog.getByText('+$1.97', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Gross +$6.25 · Fees $4.28')).toBeVisible();
    await dialog.getByRole('button', { name: 'Adjust net P&L and fees' }).click();
    await input.nth(4).fill('0');
    await expect(dialog.getByText('+$6.25', { exact: true })).toBeVisible();
    await save.click();
    await expect(dialog).toBeHidden();
    await page.setViewportSize({ width: 1280, height: 812 });
    const row = page.getByRole('row').filter({ hasText: '1.10005' }).first();
    await expect(row).toContainText('+$6.25');
    await row.click();
    await expect(input.nth(1)).toHaveValue('1.10005');
    await dialog.getByRole('button', { name: 'Adjust net P&L and fees' }).click();
    await expect(input.nth(3)).toHaveValue('6.25');
    await expect(input.nth(4)).toHaveValue('0');
    await input.nth(2).fill('1.5');
    await expect(save).toHaveAttribute('aria-disabled', 'true');
    await input.nth(2).fill('2');
    await expect(save).toHaveAttribute('aria-disabled', 'true');
    await dialog.getByRole('button', { name: 'Recalculate', exact: true }).click();
    await expect(dialog.locator('[aria-live="polite"]').getByText('+$3.94', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Recalculate', pressed: true })).toHaveText('+$3.94');
    await save.click();
    await expect(row).toContainText('+$3.94');
  });
}

test('CSV 先預覽來源、行號與疑似重複，確認後只匯入勾選的有效交易', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Trade data import & export' }).click();
  const line = '2026-01-31,6E,short,1.10005,1.1,1,6.25,0,Review,2026-01-31T02:07:21Z,2026-01-31T03:09:45Z,CSV-note';
  const csv = ['Date,Symbol,Side,Entry,Exit,Qty,PnL,Charges,AccountId,OpenedAt,ClosedAt,TradeNotes',
    line, line, line.replace('short', 'SELL'), line.replace('2026-01-31', '2026-02-30')].join('\n');
  const upload = () => page.locator('input[accept*="csv"]').setInputFiles({ name: 'check.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await upload();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/4 read · 2 valid · 3 skipped · 1 possible duplicate/)).toBeVisible();
  await expect(dialog.getByText(/Line 4 .*Long.*Short/)).toBeVisible();
  await expect(dialog.getByText(/Line 5 .*YYYY-MM-DD/)).toBeVisible();
  await expect(dialog.getByText('Review', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await upload();
  await dialog.getByRole('button', { name: 'Import 1 trade', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/Imported 1 trade to/)).toBeVisible();
  await upload();
  await expect(dialog.getByText(/2 possible duplicates/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Import 0 trades' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Full Data Export', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export all data', exact: true }).click();
  const backup = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  expect(backup.trades.filter((row: { notes: string }) => row.notes === 'CSV-note')).toEqual([
    expect.objectContaining({ pnl: 6.25, entry: 1.10005, exit: 1.1, side: 'Short', holdingMinutes: 62 }),
  ]);
});

test('總覽與報表會說明缺平倉時間的估算依據和歷史帳載值', async ({ page }) => {
  await page.goto('/');
  for (const name of ['Dashboard', 'Reports']) {
    await page.getByRole('button', { name, exact: true }).click();
    const warning = page.getByRole('note').filter({ hasText: 'Fees unknown' });
    const notice = warning.locator('summary');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('Estimated order');
    await expect(notice).toContainText(/Fees unknown.*24/);
    await notice.click();
    await expect(page.getByText(/missing close times/i)).toBeVisible();
    await expect(page.getByText(/historical trades? may include fees/i)).toBeVisible();
    await expect(page.getByText('Recorded P&L', { exact: true }).first()).toBeVisible();
  }
});

for (const width of [1280, 375]) {
  test(`空白總結在 ${width}px 只輸入一次就儲存，重新打開仍看得到`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/day/2026-01-04');
    await page.getByRole('button', { name: /write daily summary/i }).click();
    const dialog = page.getByRole('dialog');
    const notes = dialog.locator('[contenteditable="true"]');
    await notes.fill('Only one input event');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Only one input event').first()).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Daily notes' })).toHaveText('Only one input event');
    await page.getByRole('button', { name: 'Write daily summary', exact: true }).click();
    await expect(notes).toHaveText('Only one input event');
  });
}

test('每日總結打字後改變視窗寬度，草稿與編輯游標仍在原處', async ({ page }) => {
  await page.goto('/day/2026-01-05');
  await page.getByRole('button', { name: /write daily summary/i }).click();
  const dialog = page.getByRole('dialog');
  const notes = dialog.locator('[contenteditable="true"]');
  await notes.fill('Do not erase me');
  await page.setViewportSize({ width: 375, height: 640 });
  await expect(dialog.getByText('Saved', { exact: true })).toBeVisible();
  await expect(notes).toHaveText('Do not erase me');
  await expect(notes).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' again');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Do not erase me again').first()).toBeVisible();
});

test('逐筆筆記編輯中跨越手機寬度，避免卸載寫回舊內容', async ({ page }) => {
  await page.goto('/trades');
  const dialog = page.getByRole('dialog');
  await page.getByRole('row').nth(1).click();
  await dialog.getByRole('button', { name: 'Open Journal' }).click();
  const notes = dialog.locator('[contenteditable="true"]');
  await notes.fill('Still editing');
  await page.setViewportSize({ width: 375, height: 640 });
  await expect(dialog.getByText('Saved', { exact: true })).toBeVisible();
  await expect(notes).toHaveText('Still editing');
  await expect(notes).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('舊交易在當日頁、每日總結和日記月曆一致標為帳載損益', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Day \d+:/ }).first().click();
  await expect(page.getByText('Recorded P&L', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Open day page', exact: true }).click();
  await expect(page).toHaveURL(/\/day\//);
  await expect(page.getByText('Recorded P&L', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /write daily summary/i }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Recorded P&L', { exact: true })).toBeVisible();
  await dialog.locator('[contenteditable="true"]').fill('Reviewed the imported day.');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Journal', exact: true }).click();
  await expect(page.getByText('Recorded P&L', { exact: true })).toBeVisible();
});
