import { expect, test, type Locator, type Page } from '@playwright/test';

async function openNote(page: Page, row: Locator) {
  const action = row.getByRole('button', { name: 'Open journal', exact: true });
  await expect(action).toBeVisible();
  const symbol = await row.locator('strong').first().innerText();
  const [date] = (await row.innerText()).match(/\d{4}-\d\d-\d\d/)!;
  await expect(action).toHaveAccessibleDescription(new RegExp(date + '.*' + symbol));
  await action.click();
  const journal = page.getByRole('dialog', { name: /^Journal(?: Open full page)?$/ });
  await expect(journal).toContainText(symbol);
  const note = journal.getByRole('textbox', { name: 'Trade notes' });
  await expect(note).toBeFocused();
  // 確認手機面板能接收實際的點按，避免僅在 DOM 中位於最上層。
  await note.click({ trial: true });
  return { action, note };
}

test('商品損益第二頁可直接寫筆記，儲存後回到同一筆再續寫', async ({ page }) => {
  await page.goto('/reports');
  await page.getByRole('button', { name: 'Apex Trader Funding · Apex 50K #1' }).click();
  await page.getByRole('button', { name: 'Select all visible (7)' }).click();
  await page.keyboard.press('Escape');
  const contract = page.getByRole('region', { name: 'P&L by Symbol' }).getByRole('button', { name: /MNQ/ });
  await contract.click();
  const detail = page.getByRole('dialog', { name: 'MNQ' });
  await detail.getByRole('button', { name: 'Next page' }).click();
  const row = detail.getByRole('listitem').nth(8);
  const { action, note } = await openNote(page, row);
  await page.keyboard.insertText('二次確認');
  await page.keyboard.press('Escape');
  await expect(action).toBeFocused();
  await expect(action).toBeInViewport();
  await expect(detail).toContainText('26–42');
  await action.press('Enter');
  await expect(note).toBeFocused();
  await expect(note).toHaveText(/二次確認$/);
  await page.keyboard.press('Escape');
  await expect(action).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(contract).toBeFocused();
});

for (const scope of ['R', 'drawdown', 'equity']) {
  test(`手機 ${scope} 明細可按筆記，返回不離開明細`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 750 });
    await page.goto(scope === 'equity' ? '/' : '/reports');
    const trigger = scope === 'R'
      ? page.getByRole('region', { name: 'R-Multiple Distribution' }).getByRole('button', { disabled: false }).first()
      : page.getByRole('button', { name: scope === 'equity' ? 'Equity history' : /Max Drawdown.*View trades/i });
    await trigger.click();
    const dialog = page.getByRole('dialog').first();
    const row = dialog.getByRole('listitem').first();
    if (scope === 'equity') {
      const date = row.locator('time');
      await expect(date).toHaveText(/^\d{4}-\d\d-\d\d$/);
      expect(await date.evaluate(el => el.getClientRects().length)).toBe(1);
      await expect(row.getByRole('button', { name: 'Open journal' })).toHaveAccessibleDescription(/Apex Trader Funding/);
      expect(await row.innerText()).not.toContain('Apex Trader Funding');
    }
    const { action } = await openNote(page, row);
    await page.getByRole('dialog', { name: 'Journal', exact: true }).getByRole('button', { name: 'Back' }).click();
    await expect(action).toBeFocused();
    expect(await row.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  });
}
