import { expect, test, type Locator } from '@playwright/test';

async function glyph(button: Locator) {
  await expect(button).toBeVisible();
  await expect(button).toHaveAccessibleName(/.+/);
  await expect(button).not.toHaveAttribute('title');
  await expect(button).toHaveText('');
  await expect(button.locator('svg[aria-hidden="true"]')).toHaveCount(1);
  const box = (await button.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(36);
}

test('交易與帳本各項操作直接使用圖示，確認視窗先聚焦取消，選取後焦點可回來', async ({ page }) => {
  await page.goto('/trades', { waitUntil: 'domcontentloaded' });
  const main = page.getByRole('main');
  const dialog = page.getByRole('dialog');
  await glyph(main.getByRole('button', { name: '+ Add Trade', exact: true }));
  const row = main.getByRole('row').nth(1);
  const edit = row.getByRole('button', { name: 'Edit trade' });
  await glyph(row.getByRole('button', { name: 'Open journal' }));
  await glyph(edit);
  await edit.click();
  for (const name of ['Save', 'Delete', 'Close']) await glyph(dialog.getByRole('button', { name, exact: true }));
  await expect(dialog.getByRole('button', { name: /^(Close|Cancel)$/ })).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  const cancel = page.getByRole('dialog').last().getByRole('button', { name: 'Cancel', exact: true });
  await expect(cancel).toBeFocused();
  await glyph(cancel);
  await cancel.click();
  await page.keyboard.press('Escape');
  await expect(edit).toBeFocused();
  await page.getByRole('button', { name: 'Funding', exact: true }).click();
  await glyph(main.getByRole('button', { name: /Add Transaction/i }));
  await glyph(main.getByRole('button', { name: 'Edit', exact: true }).first());
  await glyph(main.getByRole('button', { name: 'Delete', exact: true }).first());
});
