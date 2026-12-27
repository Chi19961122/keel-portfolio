import { expect, test, type Page, type Locator } from '@playwright/test';

const button = (root: Page | Locator, name: string | RegExp) =>
  root.getByRole('button', { name, exact: typeof name === 'string' });

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date(2026, 9, 23, 12, 34));
  await page.goto('/trades');
});

test('交易時間可直接輸入或鍵盤選取，取消只關閉時鐘並保留已填值', async ({ page }) => {
  await button(page, '+ Add Trade').click();
  await button(page.getByRole('dialog'), 'Time').click();
  const input = page.locator('[data-trade-field=entryTime]');
  const trigger = button(page, 'Choose entry time');
  const picker = page.getByRole('dialog', { name: 'Choose entry time' });
  const hour = picker.getByRole('listbox', { name: 'Hour' });
  const minute = picker.getByRole('listbox', { name: 'Minute' });
  await input.press('Alt+ArrowDown');
  await expect(hour).toBeFocused();
  for (const key of ['Home', 'ArrowDown', 'ArrowDown', 'Enter']) await hour.press(key);
  await expect(minute).toBeFocused();
  await minute.press('End');
  await minute.press('Enter');
  await expect(picker).toBeHidden();
  await expect(input).toHaveValue('02:59');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await hour.press('End');
  await hour.press('ArrowRight');
  await expect(minute).toBeFocused();
  await minute.press('PageUp');
  await page.keyboard.press('Escape');
  await expect(input).toHaveValue('02:59');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await button(picker, 'Use current time').click();
  await expect(input).toHaveValue('12:34');
  await trigger.click();
  await button(picker, 'Clear time').click();
  await expect(input).toHaveValue('');
  await input.fill('00:00');
  await expect(input).toHaveValue('00:00');
});

test.describe('手機', () => {
  test.use({ viewport: { width: 320, height: 680 }, hasTouch: true });

  test('整個時間欄可點，先選時或先選分都能完成，跨夜警示不推動操作鍵', async ({ page }) => {
    await button(page, 'Add trade').tap();
    const form = page.getByRole('dialog').first();
    await button(form, 'Time').tap();
    const save = button(form, 'Save');
    const original = await save.boundingBox();
    for (const [field, title, parts] of [
      ['entryTime', 'Choose entry time', [['Hour', '22'], ['Minute', '10']]],
      ['exitTime', 'Choose exit time', [['Minute', '30'], ['Hour', '01']]],
    ] as const) {
      await button(form, title).tap({ position: { x: 16, y: 14 } });
      const panel = page.getByRole('dialog', { name: title });
      await expect(panel).toBeInViewport({ ratio: 0.99 });
      for (const [name, choice] of parts) {
        await panel.getByRole('listbox', { name }).getByRole('option', { name: choice, exact: true }).tap();
      }
      await expect(panel).toBeHidden();
      await expect(form.locator('[data-trade-field=' + field + ']')).toHaveValue(field === 'entryTime' ? '22:10' : '01:30');
      await expect(page.getByRole('tooltip')).toHaveCount(0);
    }
    await form.getByRole('checkbox', { name: /Closed next day/ }).tap();
    expect(await save.boundingBox()).toEqual(original);
  });

  test('月曆及年月面板四至六週保持同高，可選閏日並取消下次選取', async ({ page }) => {
    await button(page, 'Add trade').tap();
    const form = page.getByRole('dialog').first();
    const trigger = button(form, /^Date · /);
    await trigger.tap();
    const picker = page.getByRole('dialog', { name: 'Date', exact: true });
    await expect(picker).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const initial = await picker.boundingBox();
    const prev = button(picker, 'Previous year');
    const next = button(picker, 'Next year');
    const change = button(picker, 'Choose month');
    for (const [month, year] of [['February', 2026], ['August', 2026], ['February', 2024]] as const) {
      await change.tap();
      expect(await picker.boundingBox()).toEqual(initial);
      if (year < 2026) {
        const bounds = await next.boundingBox();
        await prev.tap();
        await prev.tap();
        expect(await next.boundingBox()).toEqual(bounds);
      }
      await button(picker, month + ' ' + year).tap();
      expect(await picker.boundingBox()).toEqual(initial);
    }
    await button(picker, 'Feb 29, 2024').tap();
    await expect(trigger).toHaveAccessibleName('Date · Feb 29, 2024');
    await trigger.tap();
    await change.tap();
    await next.tap();
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    await expect(trigger).toHaveAccessibleName('Date · Feb 29, 2024');
    await expect(trigger).toBeFocused();
  });
});
