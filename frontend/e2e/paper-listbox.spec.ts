import { expect, test, type Locator, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

const combo = (root: Page | Locator, name: string) => root.getByRole('combobox', { name, exact: true });

test('精確商品可鍵入定位，確認前不改篩選，Escape 保留原值及焦點', async ({ page }) => {
  await page.goto('/trades');
  const symbol = combo(page, 'Exact symbol');
  const list = page.getByRole('listbox', { name: 'Exact symbol' });
  await symbol.focus();
  await symbol.pressSequentially('mnq');
  const target = list.getByRole('option', { name: 'MNQ', exact: true });
  await expect(target).toBeVisible();
  await expect(symbol).toHaveAttribute('aria-activedescendant', (await target.getAttribute('id'))!);
  await expect(symbol).toHaveAttribute('value', '');
  await symbol.press('Enter');
  await expect(symbol).toHaveAttribute('value', 'MNQ');
  await expect(list).toHaveCount(0);
  await symbol.press('ArrowUp');
  await expect(target).toHaveAttribute('aria-selected', 'true');
  await symbol.press('Home');
  await expect(list.getByRole('option').first()).toHaveAttribute('aria-selected', 'false');
  await symbol.press('Escape');
  await expect(symbol).toBeFocused();
  await expect(symbol).toHaveAttribute('value', 'MNQ');
});

test('帳本表單的類型清單不推動畫面，鍵盤和點外部均可單獨關閉', async ({ page }) => {
  await page.goto('/funding');
  await page.getByRole('button', { name: '+ Add Transaction' }).click();
  const dialog = page.getByRole('dialog');
  const type = combo(dialog, 'Type');
  const menu = page.getByRole('listbox', { name: 'Type' });
  await expect(type).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const before = await type.boundingBox();
  const rect = await dialog.boundingBox();
  await type.click();
  await type.press('End');
  await expect(menu.getByRole('option').last()).toBeInViewport({ ratio: 1 });
  await type.press('Escape');
  await expect(menu).toBeHidden();
  await expect(type).toBeFocused();
  await type.click();
  await dialog.getByText('Add Transaction', { exact: true }).click();
  await expect(menu).toBeHidden();
  await expect(dialog).toBeVisible();
  expect(await type.boundingBox()).toEqual(before);
  expect(await dialog.boundingBox()).toEqual(rect);
  await expect(dialog.locator('select')).toHaveCount(0);
});

test.describe('單手操作', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 570 } });
  test('下拉可在窄螢幕往上展開，選項及觸發鈕不重疊，長清單可滑動', async ({ page }) => {
    await page.goto('/trades');
    await page.getByRole('button', { name: 'Filters & sort' }).tap();
    const field = combo(page, 'Sort by');
    const list = page.getByRole('listbox', { name: 'Sort by' });
    await field.tap();
    await expect(list).toBeInViewport({ ratio: 1 });
    const trigger = (await field.boundingBox())!;
    const box = (await list.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(trigger.y);
    expect(await list.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
    await list.getByRole('option').last().tap();
    await expect(list).toBeHidden();
    await expect(field).toHaveAttribute('value', 'r-desc');
    await field.tap();
    await expect(list.getByRole('option').last()).toBeInViewport({ ratio: 1 });
    await field.tap();
    await expect(list).toBeHidden();
    await expect(page.locator('main select')).toHaveCount(0);
  });
});
