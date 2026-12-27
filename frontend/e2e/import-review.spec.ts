import { chooseInstrument } from './tradeEntry';
import { expect, test, type Page } from '@playwright/test';

const tradeData = 'Trade data import & export';
const paste = 'Paste Import';
const csvTitle = 'Review CSV import';
const tsv = [
  ['PaperLab', 'FIXTURE-ONE', 'MNQ', '2026/3/3 09:00:00', '2026/3/3 09:15:00', 'long', 2, 310, 312.5, '8.00', '2.00'].join('\t'),
  ['PaperLab', 'FIXTURE-ONE', 'MES', '2026/3/4 10:00:00', '2026/3/4 10:15:00', 'short', 2, 450, 448, '18.00', '2.00'].join('\t'),
].join('\n');
const sample = [
  'Date,Symbol,Side,Entry,Exit,Qty,AccountId',
  '2026-03-03,MNQ,Long,310,312.5,2,FIXTURE-ONE',
  '2026-03-04,MES,Short,450,448,2,FIXTURE-ONE',
].join('\n');

async function openData(page: Page, width: number) {
  await page.setViewportSize({ width, height: 780 });
  await page.goto('/settings', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: tradeData }).click();
}

async function upload(page: Page, csv: string) {
  await page.locator('input[accept*="csv"]').setInputFiles({
    name: 'review.csv', mimeType: 'text/csv', buffer: Buffer.from(csv),
  });
  return page.getByRole('dialog', { name: csvTitle, exact: true });
}

for (const mobile of [false, true]) {
  test((mobile ? '手機上的 CSV' : '桌面的貼上匯入') + '旋轉後保留來源、帳戶及勾選，確認後回到操作頁', async ({ page }) => {
    const start = mobile ? 375 : 1280;
    const end = mobile ? 1024 : 320;
    await openData(page, start);
    const dialog = page.getByRole('dialog', { name: mobile ? csvTitle : paste, exact: true });
    if (mobile) await upload(page, sample);
    else {
      await page.getByRole('button', { name: paste, exact: true }).click();
      await dialog.getByRole('textbox').fill(tsv);
    }
    await expect(dialog.getByRole('status')).toContainText('2 read · 2 valid');
    await dialog.getByRole('combobox').click();
    await page.getByRole('option', { name: /Lucid 50K Eval/ }).click();
    await dialog.getByRole('checkbox').first().uncheck();
    for (const width of [end, start, end]) {
      await page.setViewportSize({ width, height: width === 1024 ? 390 : 780 });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole('combobox')).toContainText('Lucid 50K Eval');
      await expect(dialog.getByRole('checkbox').first()).not.toBeChecked();
      await expect(dialog.getByRole('checkbox').last()).toBeChecked();
      if (!mobile) await expect(dialog.getByRole('textbox')).toHaveValue(tsv);
    }
    await dialog.getByRole('button', { name: 'Import 1 trade', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(/Imported 1 trade to .*Lucid 50K Eval/)).toBeVisible();
    await page.getByRole('button', { name: paste, exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: paste, exact: true })).toBeHidden();
    await expect(page.getByRole('button', { name: paste, exact: true })).toBeFocused();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page.getByRole('button', { name: tradeData })).toBeVisible();
  });
}

test('預設顯示的平台編輯也保留未送出的內容', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await page.goto('/settings');
  await page.getByRole('button', { name: '+ Add platform' }).click();
  const name = page.getByRole('dialog').getByRole('textbox', { name: 'Platform name' });
  await name.fill('Desk');
  await page.setViewportSize({ width: 375, height: 750 });
  await expect(name).toHaveValue('Desk');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(name).toBeHidden();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('button', { name: tradeData })).toBeVisible();
});

test('交易頁直接貼報表或選 CSV 先到核對，搜尋欄貼上不會誤開，取消不寫入', async ({ page }) => {
  await page.goto('/trades');
  const main = page.getByRole('main');
  const dialog = page.getByRole('dialog');
  const pasteEvent = (text: string) => page.evaluate((value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', value);
    return document.activeElement!.dispatchEvent(new ClipboardEvent('paste', {
      clipboardData, bubbles: true, cancelable: true,
    }));
  }, text);
  await expect(main.getByRole('button', { name: paste })).toBeVisible();
  await main.getByRole('searchbox').focus();
  expect(await pasteEvent(tsv)).toBe(true);
  await expect(dialog).toHaveCount(0);
  await main.getByRole('heading', { level: 1 }).click();
  expect(await pasteEvent('unrelated text')).toBe(true);
  await expect(dialog).toHaveCount(0);
  expect(await pasteEvent(tsv)).toBe(false);
  await expect(dialog.getByRole('textbox')).toHaveValue(tsv);
  await expect(dialog.getByRole('status')).toContainText('2 read · 2 valid');
  await expect(dialog.getByRole('button', { name: 'Import 2 trades' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 640 });
  const csv = main.getByRole('button', { name: 'Import CSV', exact: true });
  await expect(csv).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await csv.click();
  await (await chooser).setFiles({ name: 'preview.csv', mimeType: 'text/csv', buffer: Buffer.from(sample) });
  await expect(dialog).toHaveAccessibleName(csvTitle);
  await expect(dialog.getByRole('checkbox')).toHaveCount(2);
  await dialog.getByRole('checkbox').last().uncheck();
  await page.setViewportSize({ width: 1200, height: 800 });
  await dialog.getByRole('button', { name: 'Import 1 trade', exact: true }).click();
  await expect(main.getByRole('status')).toContainText('Imported 1 trade to');
  await expect(page).toHaveURL(/\/trades$/);
  await main.getByRole('button', { name: paste, exact: true }).click();
  await expect(dialog.getByRole('textbox')).toBeFocused();
  await dialog.getByRole('textbox').fill(tsv);
  await expect(dialog.getByRole('checkbox').first()).not.toBeChecked();
  await expect(dialog.getByRole('checkbox').last()).toBeChecked();
});

test('分頁保留勾選，重複篩選只影響畫面，匯入涵蓋所有頁面', async ({ page }) => {
  await openData(page, 1280);
  const lines = Array.from({ length: 52 }, (_, i) => '2025-07-03,NQ,Long,100,' + (i + 101) + ',1,1.01,0.10,provided');
  const csv = ['Date,Symbol,Side,Entry,Exit,Qty,PnL,Charges,PnLSource', ...lines, lines[0]].join('\n');
  const dialog = await upload(page, csv);
  const summary = dialog.getByRole('group', { name: 'Selected across all pages' });
  await expect(dialog.getByRole('checkbox')).toHaveCount(25);
  await expect(summary).toContainText('+$52.52');
  await expect(summary).toContainText('$5.20');
  await dialog.getByRole('checkbox', { name: 'Include line 2', exact: true }).uncheck();
  await dialog.getByRole('button', { name: 'Next page' }).first().click();
  await dialog.getByRole('checkbox', { name: 'Include line 27' }).uncheck();
  const next = dialog.getByRole('button', { name: 'Last page' }).last();
  await next.click();
  await expect(dialog.getByRole('checkbox')).toHaveCount(3);
  await expect(dialog.getByRole('checkbox').first()).toBeInViewport({ ratio: 1 });
  await expect(summary).toContainText('+$50.50');
  await dialog.getByRole('button', { name: 'Duplicates', exact: true }).click();
  const duplicate = dialog.getByRole('checkbox');
  await expect(duplicate).toHaveCount(1);
  await expect(duplicate).not.toBeChecked();
  await duplicate.check();
  await expect(summary).toContainText('+$51.51');
  await dialog.getByRole('button', { name: 'Clear all pages' }).click();
  await expect(dialog.getByRole('button', { name: 'Import 0 trades' })).toBeDisabled();
  await expect(summary).not.toContainText('$0.00');
  await dialog.getByRole('button', { name: 'Reset selection' }).click();
  await expect(duplicate).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Selected', exact: true }).click();
  await expect(dialog.getByRole('checkbox')).toHaveCount(25);
  const first = dialog.getByRole('checkbox', { name: 'Include line 2', exact: true });
  await expect(first).toBeChecked();
  await first.click();
  await expect(first).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Import 51 trades' }).click();
  await expect(page.getByText(/Imported 51 trades to/)).toBeVisible();
  await upload(page, csv);
  await expect(dialog.getByRole('status')).toContainText('52 possible duplicates');
  await expect(dialog.getByRole('checkbox', { name: 'Include line 2', exact: true })).toBeChecked();
});

test('窄螢幕可核對實際時間、帳戶與金額，原始淨額不重扣，點值不明先提醒', async ({ page }) => {
  await openData(page, 320);
  const csv = [
    'Date,Symbol,Side,Entry,Exit,Qty,PnL,Charges,PnLSource,AccountId,TradeNotes,OpenedAt,ClosedAt',
    '2026-07-07,NQ,Long,100,110,1,,,,' + 'A'.repeat(128) + ',' + '細'.repeat(180) + ',2026-07-07T01:18:43.123456Z,2026-07-07T01:20:17.654321Z',
    '2026-07-09,ES,Short,105,98,1,-5.72,1.50,provided,Desk,first,,',
    '2026-07-10,ES,Long,100,110,1,2,,,Desk,second,,',
    '2026-07-11,QQQQ,Long,100,110,1,,,,Desk,third,,',
  ].join('\n');
  const dialog = await upload(page, csv);
  const summary = dialog.getByRole('group', { name: 'Selected across all pages' });
  await expect(summary).toContainText('Recorded P&L');
  await expect(summary).toContainText('+$202.00');
  await expect(summary).toContainText('Known fees');
  await expect(summary).toContainText('$5.78');
  await expect(dialog).toContainText('2 missing fees');
  await expect(dialog).toContainText('point value of 1');
  await expect(dialog).toContainText('18:43.123456');
  await expect(dialog).toContainText('20:17.654321');
  await dialog.getByRole('button', { name: 'Review trades', exact: true }).click();
  await expect(dialog.getByRole('region', { name: 'Review trades' })).toBeFocused();
  await expect(dialog.getByRole('checkbox').first()).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('button', { name: 'Import 4 trades' })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Import 4 trades' })).toBeInViewport({ ratio: 1 });
  for (const width of [320, 375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 700 });
    const overflow = await dialog.evaluate((el) => [el, ...el.querySelectorAll('*')].filter((node) =>
      node.clientWidth > 0 && node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX !== 'hidden'
    ).map((node) => node.className));
    expect(overflow).toEqual([]);
  }
  await dialog.getByRole('checkbox', { name: 'Include line 5' }).uncheck();
  await dialog.getByRole('checkbox', { name: 'Include line 4' }).uncheck();
  await expect(summary).toContainText('Net P&L');
  await expect(summary).toContainText('+$190.00');
  await expect(dialog).not.toContainText('2 missing fees');
});

test('超出精度的自動金額在表單和原檔行號提示，原檔明示淨額仍可匯入', async ({ page }) => {
  await page.goto('/trades');
  await page.getByRole('button', { name: /^(?:\+ )?Add trade$/i }).click();
  const form = page.getByRole('dialog');
  await chooseInstrument(form, 'NQ');
  const numbers = form.getByRole('spinbutton');
  await numbers.nth(0).fill('100');
  await numbers.nth(1).fill('10000000000');
  await numbers.nth(2).fill('100000');
  const save = form.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toHaveAttribute('aria-disabled', 'true');
  await save.press('Enter');
  await expect(form.getByRole('alert')).toContainText('too large');
  await expect(numbers.nth(2)).toBeFocused();
  await numbers.nth(1).fill('110');
  await numbers.nth(2).fill('1');
  await expect(form).toContainText('+$195.72');
  await save.click();
  await expect(form).toBeHidden();

  await openData(page, 375);
  const csv = [
    'Date,Symbol,Side,Entry,Exit,Qty,PnL,Charges,PnLSource,TradeNotes',
    '2024-01-01,ES,Long,100,102,1,,,,"note',
    'on two lines"',
    '2024-01-02,NQ,Long,100,10000000000,100000,,,,bad',
    '2024-01-02,NQ,Long,100,10000000000,100000,49.98,1,provided,good',
  ].join('\n');
  const dialog = await upload(page, csv);
  await expect(dialog.getByRole('status')).toContainText('3 read · 2 valid · 1 skipped · 0 possible duplicates');
  await expect(dialog.getByText(/Line 4 .*too large/)).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: 'Include line 5' })).toBeChecked();
  await expect(dialog.getByRole('group', { name: 'Selected across all pages' })).toContainText('+$145.70');
  await dialog.getByRole('button', { name: 'Import 2 trades' }).click();
  await expect(page.getByText(/Imported 2 trades/)).toBeVisible();
});
