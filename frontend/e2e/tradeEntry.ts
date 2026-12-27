import { expect, type Locator } from '@playwright/test';

/** 交易單的商品選單掛在表單外，使用者明確選取後才更新點值。 */
export async function chooseInstrument(form: Locator, code: string) {
  const search = form.locator('[data-trade-field="symbol"]');
  await search.click();
  await form.page().getByRole('option', { name: code, exact: true }).click();
  await expect(search).toHaveValue(code);
  await expect(search).toHaveAttribute('aria-expanded', 'false');
}
