import { expect, test } from '@playwright/test';

test('單日頁閒置後直接展開手機覆盤，不重掛讀取面板或遺失鍵盤焦點', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const files: string[] = [];
  page.on('requestfinished', r => files.push(new URL(r.url()).pathname));
  await page.goto('/day/2026-01-08');
  await expect.poll(() => files.some(path => path.endsWith('/CalendarPage.tsx'))).toBe(true);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.evaluate(() => {
    document.documentElement.dataset.pendingCount = '0';
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof Element && node.querySelector('[role="dialog"][data-pending]')) {
          document.documentElement.dataset.pendingCount = '1';
        }
      }
    }).observe(document.body, { childList: true });
  });
  const trigger = page.getByRole('button', { name: 'Write daily summary', exact: true }).first();
  await trigger.click();
  await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Daily notes' })).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('data-pending-count', '0');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

for (const width of [1280, 390]) {
  test(`${width}px 帳目只進場一次，輸入與重新聚焦不重播，減少動態直接可用`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const files: string[] = [];
    page.on('requestfinished', r => files.push(new URL(r.url()).pathname));
    await page.goto('/funding');
    const add = page.getByRole('button', { name: /Add Transaction/ });
    await expect.poll(() => files.some(path => path.endsWith('/TransactionModal.tsx'))).toBe(true);
    await page.evaluate(() => {
      document.addEventListener('animationstart', ({ target }) => {
        if (target instanceof Element && target.matches('[role=dialog], [data-modal-overlay]')) {
          const root = document.documentElement;
          root.dataset.openings = String(Number(root.dataset.openings || 0) + 1);
        }
      });
    });
    const panel = page.getByRole('dialog', { name: 'Add Transaction' });
    const field = panel.locator('input[type=number]');
    await add.click();
    await expect(field).toBeFocused();
    await expect(page.locator('[data-modal-overlay]')).toHaveCSS('backdrop-filter', 'none');
    await expect(panel).toHaveCSS('animation-duration', '0.12s');
    await expect(page.locator('html')).toHaveAttribute('data-openings', '1');
    await field.fill('50');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(2);
    await expect(page.locator('html')).toHaveAttribute('data-openings', '2');
    await page.keyboard.press('Escape');
    await expect(field).toHaveValue('50');
    await expect(page.locator('html')).toHaveAttribute('data-openings', '2');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(panel).toHaveCSS('animation-name', 'none');
  });
}
