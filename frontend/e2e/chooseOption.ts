import { expect, type Locator } from '@playwright/test';

/** 透過畫面點擊按鈕和浮層選項，避免直接操作 DOM 跳過焦點、遮擋與捲動問題。 */
export async function chooseOption(trigger: Locator, pick: string | { label: string } | { index: number }) {
  await trigger.click();
  const menu = trigger.page().getByRole('listbox');
  await expect(menu).toBeVisible();
  await expect(trigger).toHaveAttribute('aria-controls', (await menu.getAttribute('id'))!);
  const option = typeof pick === 'string' ? menu.locator(`[role="option"][data-value=${JSON.stringify(pick)}]`)
    : 'index' in pick ? menu.getByRole('option').nth(pick.index)
    : menu.getByRole('option', { name: pick.label, exact: true });
  const value = await option.getAttribute('data-value');
  await option.click();
  await expect(menu).toBeHidden();
  await expect(trigger).toHaveAttribute('value', value!);
}
