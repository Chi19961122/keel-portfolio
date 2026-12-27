import { expect, test, type Page } from '@playwright/test';

const day = (page: Page, number: number) =>
  page.getByRole('button', { name: new RegExp(`^(Day )?${number}(:|, no trades)`) });
const daily = (page: Page) => page.getByRole('textbox', { name: 'Daily notes' });
const action = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 22, 13));
});

test('手機日曆連點無交易日可接續原稿，展開與補登仍對應選中日期', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 635 });
  await page.goto('/calendar?month=2022-04');
  await day(page, 5).click();
  await expect(page).toHaveURL(/\/calendar\?month=2022-04$/);
  await expect(daily(page)).toBeFocused();
  await expect(daily(page)).toBeInViewport();
  await page.keyboard.insertText('休市');
  await day(page, 6).click();
  await expect(daily(page)).toBeFocused();
  await expect(daily(page)).toBeEmpty();
  await page.keyboard.insertText('備忘');
  await day(page, 5).click();
  await expect(daily(page)).toBeFocused();
  await page.keyboard.insertText('不進場');
  await expect(daily(page)).toHaveText('休市不進場');
  await action(page, 'Add trade for Apr 5, 2022').click();
  await expect(page.getByRole('dialog').getByText('Apr 5, 2022', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  const expand = action(page, 'Open day page');
  await expand.click();
  await expect(page).toHaveURL(/\/day\/2022-04-05$/);
  await expect(daily(page)).toHaveText('休市不進場');
  await action(page, 'Back').click();
  await expect(expand).toBeFocused();
  await expect(day(page, 5)).toHaveAttribute('aria-pressed', 'true');
  await day(page, 6).press('Enter');
  await expect(daily(page)).toHaveText('備忘');
  await expect(daily(page)).toBeFocused();
});

test('首頁選日、鉛筆與當日頁可直接接續文末，編輯原文時不重置游標', async ({ page }) => {
  await page.goto('/');
  await day(page, 22).click();
  const notes = daily(page);
  await expect(notes).toBeFocused();
  await page.keyboard.insertText('訊號');
  await day(page, 23).click();
  await expect(notes).toBeFocused();
  await expect(notes).toBeEmpty();
  await day(page, 22).click();
  await expect(notes).toBeFocused();
  await page.keyboard.insertText('出現');
  await expect(notes).toHaveText('訊號出現');
  await notes.press('Home');
  await page.keyboard.insertText('等');
  await page.keyboard.insertText('待');
  await expect(notes).toHaveText('等待訊號出現');
  await action(page, 'Day review').click();
  await page.keyboard.insertText('後');
  await expect(notes).toHaveText('等待訊號出現後');
  await action(page, 'Calendar').click();
  await day(page, 22).click();
  await expect(page).toHaveURL(/\/day\/2026-10-22$/);
  await expect(notes).toBeFocused();
  await page.keyboard.insertText('進場');
  await expect(notes).toHaveText('等待訊號出現後進場');
});

test('手機日曆交易列與筆記時間軸單點即寫，跨尺寸續寫不需再點編輯區', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto('/calendar');
  await page.getByRole('button', { name: /^Day \d+:/ }).first().click();
  const row = page.getByRole('main').getByRole('button').filter({ hasText: '→' }).first();
  const dialog = page.getByRole('dialog');
  const entry = dialog.getByRole('textbox', { name: 'Trade notes' });
  await row.click();
  await expect(entry).toBeEditable();
  await expect(entry).toBeFocused();
  await page.keyboard.insertText('確認');
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
  await action(page, 'Journal').click();
  const card = page.getByRole('button').filter({ hasText: '確認' });
  for (const [width, suffix] of [[390, '趨勢'], [1280, '方向']] as const) {
    await page.setViewportSize({ width, height: 780 });
    await card.click();
    await expect(entry).toBeEditable();
    await expect(entry).toBeFocused();
    const existing = await entry.innerText();
    expect(existing).toContain('確認');
    await page.keyboard.insertText(suffix);
    await expect(entry).toHaveText(existing + suffix);
    await page.keyboard.press('Escape');
    await expect(card).toBeFocused();
  }
  await expect(card).toContainText('確認趨勢方向');
});
