import { chooseInstrument } from './tradeEntry';
import { expect, test } from '@playwright/test';

test('帳戶及標籤可用鍵盤選取。Esc 只收選單，Tab 移到下一個控制項', async ({ page }) => {
  await page.goto('/trades', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: '+ Add Trade', exact: true }).click();
  const form = page.getByRole('dialog');
  const entry = form.getByRole('spinbutton', { name: 'Entry', exact: true });
  await entry.fill('100.25');
  const account = form.getByRole('combobox', { name: 'Account', exact: true });
  await expect(account).toContainText('Apex');
  await account.press('ArrowDown');
  const menu = page.getByRole('listbox', { name: 'Account' });
  await expect(menu).toBeVisible();
  await expect(account).toHaveAttribute('aria-controls', (await menu.getAttribute('id'))!);
  await account.press('End');
  const last = menu.getByRole('option').last();
  await expect(last).toBeInViewport();
  await expect(account).toHaveAttribute('aria-activedescendant', (await last.getAttribute('id'))!);
  await account.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(account).toBeFocused();
  await expect(account).toContainText('Apex');
  await expect(entry).toHaveValue('100.25');
  await account.click();
  await page.mouse.click(4, 4);
  await expect(menu).toHaveCount(0);
  await expect(entry).toHaveValue('100.25');
  await account.click();
  await account.press('End');
  const text = await last.innerText();
  await account.press('Enter');
  await expect(account).toHaveText(text);
  await account.press('Space');
  await expect(menu).toBeVisible();
  await account.press('Tab');
  await expect(menu).toHaveCount(0);
  await expect(form.getByRole('button', { name: /^Date ·/ })).toBeFocused();
  await page.keyboard.press('Tab');
  const symbol = form.getByRole('combobox', { name: /Search symbol/ });
  await expect(symbol).toBeFocused();
  await expect(symbol).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Tab');
  await expect(symbol).toHaveAttribute('aria-expanded', 'false');
  for (const name of ['Long', 'Short']) {
    await expect(form.getByRole('button', { name, exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
  }
  await expect(entry).toBeFocused();

  const tag = form.getByRole('combobox', { name: 'Strategy', exact: true });
  await expect(tag).toHaveAccessibleDescription('No strategy');
  await tag.click();
  await tag.press('End');
  await tag.press('Enter');
  await expect(tag).not.toHaveAccessibleDescription('No strategy');
  await tag.click();
  await tag.press('Home');
  await tag.press('Enter');
  await expect(tag).toHaveAccessibleDescription('No strategy');
  await expect(entry).toHaveValue('100.25');
  await tag.press('Escape');
  const discard = page.getByRole('dialog', { name: 'Discard unsaved changes?' });
  await expect(discard.getByRole('button', { name: 'Keep editing' })).toBeFocused();
  await discard.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(form).toHaveCount(0);
});

for (const width of [1280, 375]) {
  test(`交易方向、金額、跨夜與欄位錯誤在 ${width}px 一致，半截輸入不能當空白`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 375 ? 720 : 920 });
    await page.goto('/trades', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /^(?:\+ )?Add trade$/i }).click();
    const form = page.getByRole('dialog');
    const side = form.getByRole('group', { name: 'Side', exact: true });
    const long = side.getByRole('button', { name: 'Long', exact: true });
    await expect(long).toHaveAttribute('aria-pressed', 'true');
    await side.getByRole('button', { name: 'Short', exact: true }).click();
    await expect(long).toHaveAttribute('aria-pressed', 'false');
    await long.click();
    await chooseInstrument(form, 'NQ');
    const number = (name: string) => form.getByRole('spinbutton', { name, exact: true });
    const entry = number('Entry');
    const exit = number('Exit');
    const pnl = number('Net P&L (optional)');
    const fees = number('Charges (optional)');
    const save = form.getByRole('button', { name: 'Save', exact: true });
    await save.press('Enter');
    await expect(entry).toBeFocused();
    await expect(entry).toHaveAttribute('aria-invalid', 'true');
    await expect(entry).toHaveAccessibleDescription(/required/i);
    await entry.fill('100.75');
    await exit.fill('110.25');
    await form.getByRole('button', { name: 'Adjust net P&L and fees' }).click();
    await fees.fill('4.28');
    await pnl.fill('0.25');
    await expect(save).toBeEnabled();
    for (const field of [entry, exit, pnl, fees]) {
      expect(await field.evaluate((n: HTMLInputElement) => n.validity.valid)).toBe(true);
    }
    await pnl.clear();
    await fees.clear();
    for (const [field, raw] of [[fees, '-'], [pnl, '3e']] as const) {
      await field.pressSequentially(raw);
      await expect(field).toHaveAttribute('aria-invalid', 'true');
      await expect(field).toHaveAccessibleDescription(/decimal|number/);
      await expect(save).toBeDisabled();
      await save.press('Enter');
      await expect(field).toBeFocused();
      await field.press('Control+a');
      await field.press('Backspace');
      await expect(save).toBeEnabled();
      await expect(form).toContainText('+$185.72');
    }
    await form.getByRole('button', { name: 'Time', exact: true }).click();
    const opened = form.getByLabel('Entry time (optional)', { exact: true });
    const closed = form.getByLabel('Exit time (optional)', { exact: true });
    await opened.fill('22:10');
    await closed.fill('01:30');
    await expect(closed).toHaveAccessibleDescription(/next day/);
    await expect(save).toBeDisabled();
    await form.getByRole('checkbox', { name: /Closed next day/ }).check();
    await expect(save).toBeEnabled();
    await expect(closed).toHaveAttribute('aria-invalid', 'false');
  });
}

test('捲到手續費或手機高度改變後，費用、淨額與儲存仍同時可見', async ({ page }) => {
  await page.goto('/trades', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: '+ Add Trade', exact: true }).click();
  const form = page.getByRole('dialog');
  await chooseInstrument(form, 'NQ');
  await form.getByRole('spinbutton', { name: 'Entry', exact: true }).fill('100.75');
  await form.getByRole('spinbutton', { name: 'Exit', exact: true }).fill('110.25');
  const fees = form.getByRole('spinbutton', { name: 'Charges (optional)' });
  await form.getByRole('button', { name: 'Adjust net P&L and fees' }).click();
  await fees.fill('4.28');
  const net = form.getByText('+$185.72', { exact: true });
  const breakdown = form.getByText('Gross +$190.00 · Fees $4.28', { exact: true });
  const save = form.getByRole('button', { name: 'Save', exact: true });
  for (const [width, height] of [[1280, 720], [768, 720], [641, 640], [375, 740], [320, 470]]) {
    await page.setViewportSize({ width, height });
    await fees.focus();
    await expect(fees).toHaveValue('4.28');
    await expect(net).toBeInViewport({ ratio: 0.95 });
    await expect(breakdown).toBeInViewport({ ratio: 0.95 });
    await expect(save).toBeInViewport({ ratio: 0.95 });
    await expect.poll(() => fees.evaluate((field) => {
      const rect = field.getBoundingClientRect();
      return [rect.top + 1, rect.bottom - 1].every((y) =>
        document.elementFromPoint(rect.left + rect.width / 2, y) === field,
      );
    })).toBe(true);
    await expect.poll(() => form.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
    await form.getByRole('button', { name: 'Time', exact: true }).click();
    const time = form.getByLabel('Entry time (optional)', { exact: true });
    expect((await time.boundingBox())!.width).toBeGreaterThan(112);
    await form.getByRole('button', { name: 'Adjust net P&L and fees' }).click();
  }
});

test('單日選擇器跨月，取消只收日曆，切換後仍能編輯原表單', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 490 });
  await page.goto('/day/2022-04-30', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Add trade for Apr 30, 2022' }).click();
  const form = page.getByRole('dialog', { name: 'Add Trade' });
  const entry = form.getByRole('spinbutton', { name: 'Entry', exact: true });
  await entry.fill('100.25');
  const trigger = form.getByRole('button', { name: /Date.*Apr 30, 2022/ });
  const picker = page.getByRole('dialog', { name: 'Date', exact: true });
  await trigger.click();
  await expect(picker.getByRole('button', { name: 'Apr 30, 2022', pressed: true })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(picker.getByRole('button', { name: 'May 1, 2022' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(entry).toHaveValue('100.25');
  await trigger.press('Enter');
  await page.keyboard.press('PageUp');
  await expect(picker.getByRole('button', { name: 'Mar 30, 2022' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(picker.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(picker.getByRole('button', { name: 'Today' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(picker.getByRole('button', { name: 'Previous month' })).toBeFocused();
  const next = picker.getByRole('button', { name: 'Next month' });
  await next.click();
  await expect(next).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(form.getByRole('button', { name: /Date.*May 1, 2022/ })).toBeFocused();
  await expect(entry).toHaveValue('100.25');
  await expect(picker).toHaveCount(0);
});

test('區間從已選月份開啟，反向跨年選取、完成、取消和清除互不混淆', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 31, 12));
  await page.setViewportSize({ width: 375, height: 640 });
  await page.goto('/trades', { waitUntil: 'domcontentloaded' });
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Filters & sort' }).click();
  const trigger = main.getByRole('button', { name: /^Date\b/ });
  await trigger.click();
  const picker = page.getByRole('dialog', { name: 'Date range' });
  await expect(picker).toBeInViewport({ ratio: 0.99 });
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const done = picker.getByRole('button', { name: 'Done' });
  await expect(done).toBeDisabled();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(picker.getByRole('button', { name: 'Jan 1, 2027', pressed: true })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(picker).toContainText('Dec 31, 2026');
  await expect(picker).toContainText('Jan 1, 2027');
  await done.click();
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAccessibleName(/Dec 31, 2026.*Jan 1, 2027/);
  await page.setViewportSize({ width: 320, height: 524 });
  // 日期維持一列、可點範圍加大，跨年仍完整呈現。
  await expect.poll(() => trigger.evaluate((button) => button.clientHeight)).toBeLessThanOrEqual(44);
  await expect.poll(() => trigger.evaluate((button) => button.scrollWidth - button.clientWidth)).toBe(0);
  await expect.poll(() => main.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
  await expect(main.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'false');

  await trigger.click();
  await expect(picker.getByRole('button', { name: 'Dec 31, 2026', pressed: true })).toBeFocused();
  await page.keyboard.press('Shift+PageUp');
  await expect(picker.getByRole('button', { name: 'Dec 31, 2025' })).toBeFocused();
  await page.keyboard.press('Enter');
  await done.click();
  await trigger.click();
  await expect(picker.getByRole('button', { name: 'Dec 31, 2025', pressed: true })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await picker.getByRole('button', { name: 'Cancel' }).click();
  await expect(trigger).toHaveAccessibleName(/Dec 31, 2025/);
  await trigger.click();
  await picker.getByRole('button', { name: 'Clear' }).click();
  await expect(trigger).toHaveAccessibleName('Date range');
  await expect(trigger).toHaveText('');
  await expect(trigger.locator('svg')).toBeVisible();

  await page.getByRole('button', { name: 'ZH' }).click();
  await main.getByRole('button', { name: '日期範圍', exact: true }).click();
  const zh = page.getByRole('dialog', { name: '日期範圍' });
  await expect(zh.getByRole('button', { name: '上個月' })).toBeVisible();
  await expect(zh.getByRole('button', { name: '下個月' })).toBeVisible();
  await expect(zh.getByRole('button', { name: '2026/12/31' })).toBeFocused();
  await expect(zh.getByText('日', { exact: true })).toBeVisible();
});

test('交易草稿跨過桌面與手機斷點時保留輸入焦點、值與可點範圍', async ({ page }) => {
  await page.goto('/trades');
  await page.getByRole('button', { name: '+ Add Trade', exact: true }).click();
  const form = page.getByRole('dialog');
  await chooseInstrument(form, 'NQ');
  const fees = form.getByRole('spinbutton', { name: 'Charges (optional)' });
  await form.getByRole('button', { name: 'Adjust net P&L and fees' }).click();
  await fees.fill('4.28');
  for (const [width, height] of [[320, 470], [950, 720], [375, 605], [641, 610]]) {
    await page.setViewportSize({ width, height });
    await expect(form.getByRole('button', { name: 'Save', exact: true })).toBeInViewport({ ratio: 0.95 });
    await expect.poll(() => fees.evaluate((field) => {
      const rect = field.getBoundingClientRect();
      return document.activeElement === field && [rect.top + 1, rect.bottom - 1].every((y) =>
        document.elementFromPoint(rect.left + rect.width / 2, y) === field);
    })).toBe(true);
    await expect(fees).toHaveValue('4.28');
  }
  await form.getByRole('button', { name: 'Note', exact: true }).click();
  const notes = form.getByRole('textbox', { name: 'Note', exact: true });
  await notes.fill('plan exit');
  await notes.press('Home');
  await notes.press('Shift+End');
  await page.setViewportSize({ width: 375, height: 640 });
  await expect(form.getByRole('button', { name: 'Cancel' })).toBeHidden();
  await expect(notes).toBeFocused();
  await notes.pressSequentially('review');
  await expect(notes).toHaveValue('review');
  await notes.blur();
  await page.setViewportSize({ width: 980, height: 720 });
  await expect(form.getByRole('button', { name: 'Close' })).toBeVisible();
  await expect(notes).not.toBeFocused();
});

test('商品浮層可用鍵盤按格移動，取消不換約，觸發鈕只收選單', async ({ page }) => {
  await page.goto('/trades');
  await page.getByRole('button', { name: '+ Add Trade', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Add Trade' });
  const input = form.getByRole('combobox', { name: 'Search symbol…' });
  const toggle = form.getByRole('button', { name: 'Select symbol' });
  const options = page.getByRole('listbox', { name: 'Symbol' }).getByRole('option');
  await expect(input).not.toHaveValue('');
  const original = await input.inputValue();
  await toggle.click();
  await expect(options.first()).toBeVisible();
  await input.press('Home');
  await input.press('ArrowRight');
  await input.press('ArrowDown');
  await expect(input).toHaveAttribute('aria-activedescendant', (await options.nth(5).getAttribute('id'))!);
  await input.press('Escape');
  await expect(input).toHaveValue(original);
  await expect(options).toHaveCount(0);
  await toggle.click();
  await expect(options.first()).toBeVisible();
  await toggle.click();
  await expect(options).toHaveCount(0);
  await expect(form).toBeVisible();
  await input.click();
  await input.press('End');
  const last = await options.last().innerText();
  await input.press('Enter');
  await expect(input).toHaveValue(last);
  await expect(options).toHaveCount(0);
});

test('短螢幕收合未完成的數字後，按儲存回到原欄位和錯誤', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 470 });
  await page.goto('/trades');
  await page.getByRole('button', { name: 'Add trade', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Add Trade' });
  const amounts = form.getByRole('button', { name: 'Adjust net P&L and fees' });
  const fee = form.locator('[data-trade-field=charges]');
  await form.locator('[data-trade-field=entry]').fill('100');
  await form.locator('[data-trade-field=exit]').fill('115');
  await amounts.click();
  await fee.pressSequentially('-');
  await amounts.click();
  await expect(fee).toBeHidden();
  await expect(amounts).toHaveAttribute('data-error', 'true');
  await form.getByRole('button', { name: 'Save' }).press('Enter');
  await expect(fee).toBeFocused();
  await expect(fee).toHaveAttribute('aria-invalid', 'true');
  await expect(fee).toBeInViewport({ ratio: 0.99 });
  await fee.fill('0');
  await expect(form.getByRole('button', { name: 'Save' })).toBeEnabled();
});
