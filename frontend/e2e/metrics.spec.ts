import { expect, test, type Page } from '@playwright/test';

async function allAccounts(page: Page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Apex Trader Funding · Apex 50K #1/ }).first().click();
  await page.getByRole('button', { name: 'Select all visible (7)' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: '7 accounts selected', exact: true })).toBeVisible();
}

async function checkFigures(page: Page, group: string, widths: number[]) {
  const metrics = page.getByRole('group', { name: group, exact: true });
  await expect(metrics).toContainText('%');
  await page.evaluate(() => document.fonts.ready);
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    // 桌面、手機的卡片分開渲染，等待尺寸與內容都更新後再檢查。
    await expect.poll(() => metrics.evaluate((container, w) => {
      if (innerWidth !== w) return ['resizing'];
      const issues: string[] = [];
      for (const el of container.querySelectorAll<HTMLElement>('*')) {
        if (el.closest('svg') || !el.clientHeight) continue;
        if (el.scrollWidth > el.clientWidth + 1) issues.push('overflow ' + el.textContent);
        if (el.childElementCount || !/[$%]|\dR$/.test(el.textContent ?? '')) continue;
        const range = document.createRange();
        range.selectNodeContents(el);
        if (range.getClientRects().length > 1) issues.push('wrapped ' + el.textContent);
      }
      return issues;
    }, width), { message: group + ' ' + width + 'px', timeout: 2200 }).toEqual([]);
  }
}

test('總覽及報表跨越手機、平板與桌面分界都保留完整數字', async ({ page }) => {
  await allAccounts(page);
  const widths = [320, 360, 375, 640, 641, 768, 1080, 1081, 1100, 1280, 1440];
  await checkFigures(page, 'Overview metrics', widths);
  await page.getByRole('button', { name: 'Reports', exact: true }).click();
  await checkFigures(page, 'Report metrics', widths);
});

test('分位顯示跟著登入者，總覽和報表能互相切換，手機能核對到分', async ({ page }) => {
  await allAccounts(page);
  const cents = page.getByRole('switch', { name: 'Show cents', exact: true });
  const dashboard = page.getByRole('group', { name: 'Overview metrics' });
  await page.getByRole('button', { name: 'Customize', exact: true }).click();
  await cents.click();
  await page.getByRole('switch', { name: 'Account Balance' }).click();
  await page.getByRole('switch', { name: /^Expectancy/ }).click();
  await page.keyboard.press('Escape');
  const money = /^\+?\$[\d,]+\.\d\d$/;
  const amount = await dashboard.getByText(money).first().innerText();
  expect(amount).toMatch(money);
  await expect(page.getByRole('region', { name: 'Equity Curve' })).toContainText(amount);
  const widths = [320, 375, 450, 640, 641, 1081, 1280, 1440];
  await checkFigures(page, 'Overview metrics', widths);
  await page.getByRole('button', { name: 'Reports', exact: true }).click();
  await expect(cents).toBeChecked();
  const reports = page.getByRole('group', { name: 'Report metrics' });
  await expect(reports).toContainText(amount);
  await checkFigures(page, 'Report metrics', widths);
  await page.setViewportSize({ width: 320, height: 720 });
  await cents.click();
  await expect(reports).not.toContainText(amount);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Customize', exact: true }).click();
  await expect(cents).not.toBeChecked();
  await page.keyboard.press('Escape');
  await expect(dashboard).not.toContainText(amount);
});

test('窄手機和桌面互換時，雷達圖座標與指標文字都在繪圖區內', async ({ page }) => {
  await allAccounts(page);
  const chart = page.locator('svg').filter({ hasText: 'Profit Factor' }).first();
  await expect(chart).toBeVisible();
  for (const width of [320, 375, 1081, 320]) {
    await page.setViewportSize({ width, height: 760 });
    await expect.poll(() => chart.evaluate((svg) => {
      const box = svg.getBoundingClientRect();
      if (innerWidth <= 375 && box.width > innerWidth) return ['resizing'];
      return Array.from(svg.querySelectorAll('text, .recharts-radar-polygon')).flatMap((el) => {
        const rect = el.getBoundingClientRect();
        return rect.left >= box.left - 1 && rect.right <= box.right + 1 &&
          rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1 ? [] : [el.textContent || 'polygon'];
      });
    }), { timeout: 2000 }).toEqual([]);
  }
});

test('權益明細逐頁累加到期末分位，手機可跳到最後一頁及回看當日', async ({ page }) => {
  await allAccounts(page);
  const open = page.getByRole('button', { name: 'Equity history', exact: true });
  await open.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Equity history' });
  const rows = dialog.getByRole('listitem');
  const next = dialog.getByRole('button', { name: 'Next page' });
  const first = dialog.getByRole('button', { name: 'First page' });
  const last = dialog.getByRole('button', { name: 'Last page' });
  const money = (value: string) => Math.round(Number(value.replace(/[$,]/g, '')) * 100);
  const total = money(await dialog.locator('output').innerText());
  expect(Number.isFinite(total)).toBe(true);
  await expect(first).toBeDisabled();
  await expect(rows).toHaveCount(25);
  let running = 0;
  let count = 0;
  do {
    if (count > 0) await next.press('Enter');
    await expect(rows.first()).toContainText('#' + (count + 1));
    const batch = await rows.allTextContents();
    expect(batch.length).toBeLessThanOrEqual(25);
    for (const entry of batch) {
      expect(entry).toContain('#' + ++count);
      const amounts = entry.match(/[+-]?\$[0-9,]+\.\d\d/g)!;
      expect(amounts).toHaveLength(2);
      running += money(amounts[0]);
      expect(money(amounts[1])).toBe(running);
    }
  } while (await next.isEnabled());
  expect(count).toBeGreaterThan(25);
  expect(running).toBe(total);
  await expect(dialog).toContainText(count + ' trades');
  await expect(last).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();

  await page.setViewportSize({ width: 320, height: 640 });
  await open.click();
  await expect(rows.first()).toContainText('#1');
  await last.click();
  await expect(rows.last()).toContainText('#' + count);
  await expect.poll(() => dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBe(0);
  // 只有清單捲動。跳頁時標題、關閉和翻頁按鈕應同時留在視窗內。
  await expect.poll(() => dialog.evaluate((d) => d.scrollHeight - d.clientHeight)).toBe(0);
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect.poll(() => rows.evaluateAll((items) => items.every((item) => item.scrollWidth <= item.clientWidth))).toBe(true);
  await first.click();
  await next.click();
  await expect(rows.first()).toContainText('#26');
  await dialog.getByRole('button', { name: 'Previous page' }).click();
  await expect(rows.first()).toContainText('#1');
  const day = rows.first().getByRole('button', { name: /Open day page/ });
  const date = (await day.innerText()).match(/\d{4}-\d\d-\d\d/)![0];
  await day.click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(new RegExp('/day/' + date));
});

test('總覽回撤可以核對全部逐筆損益、低點和最差日，Esc 回原卡', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const card = page.getByRole('button', { name: /Max Drawdown.*View trades/i });
  await card.click();
  const dialog = page.getByRole('dialog', { name: 'Max Drawdown' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Peak', { exact: true })).toBeVisible();
  const lowDay = dialog.getByRole('button', { name: /Trough day/ });
  const date = (await lowDay.innerText()).match(/\d{4}-\d\d-\d\d/)![0];
  await expect(dialog.getByRole('button', { name: /Worst trading day/ })).toBeVisible();
  const rows = dialog.getByRole('listitem');
  const asCents = (value: string) => Math.round(Number(value.replace(/[$,]/g, '')) * 100);
  const total = asCents(await dialog.locator('output').innerText());
  let running = 0;
  for (const row of await rows.all()) {
    const amounts = (await row.innerText()).match(/[+-]?\$[0-9,]+\.\d\d/g)!;
    running += asCents(amounts[0]);
    expect(asCents(amounts[1])).toBe(running);
  }
  expect(running).toBeLessThan(0);
  expect(running).toBe(total);
  await expect(rows.last()).toContainText(date);
  await page.keyboard.press('Escape');
  await expect(card).toBeFocused();
  await card.press('Enter');
  await lowDay.click();
  await expect(page).toHaveURL(new RegExp('/day/' + date));
});

test('整月合計能從手機日曆與月報回到同一個總覽，沒有交易時不顯示假零', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 31, 12));
  await allAccounts(page);
  await page.getByRole('button', { name: 'Calendar', exact: true }).click();
  const summary = page.getByRole('region', { name: 'Monthly summary' });
  await expect(summary).toContainText('trades');
  await expect(summary).toContainText('trading days');
  const total = await summary.getByText(/^[+-]?\$[\d,]+\.\d\d$/).innerText();
  await page.setViewportSize({ width: 320, height: 780 });
  await expect(summary).toContainText(total);
  const weeks = page.getByRole('region', { name: 'Weekly P&L' });
  const weekAmounts = await weeks.getByText(/^[+-]?\$[\d,]+\.\d\d$/).allInnerTexts();
  const cents = (amount: string) => Math.round(Number(amount.replace(/[$,]/g, '')) * 100);
  expect(weekAmounts.length).toBeGreaterThan(0);
  expect(weekAmounts.reduce((sum, amount) => sum + cents(amount), 0)).toBe(cents(total));
  expect(await summary.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.getByRole('button', { name: 'Next month', exact: true }).click();
  await expect(summary).toContainText('No trades this month');
  await expect(page.getByText('No trades this month', { exact: true }).filter({ visible: true })).toHaveCount(1);
  await expect(weeks).toHaveCount(0);
  await expect(summary).not.toContainText('$0');
  await page.getByRole('button', { name: 'Previous month', exact: true }).click();
  const link = page.getByRole('button', { name: /View October 2026 in Overview/ });
  await link.click();
  await expect(page).toHaveURL(/\/\?range=2026-10$/);
  const metrics = page.getByRole('group', { name: 'Overview metrics' });
  await page.getByRole('button', { name: 'Customize', exact: true }).click();
  await page.getByRole('switch', { name: 'Show cents', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(metrics).toContainText(total);
  await page.goBack();
  await expect(summary).toContainText(total);
  await expect(page).toHaveURL(/\/calendar\?month=2026-10$/);
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.getByRole('button', { name: 'Reports', exact: true }).click();
  await page.locator('summary[aria-label="View monthly totals"]').click();
  await expect(link).toContainText(total);
  await link.press('Enter');
  await expect(page).toHaveURL(/\/\?range=2026-10$/);
  await expect(metrics).toContainText(total);
  await page.getByRole('button', { name: 'Year', exact: true }).click();
  await summary.getByRole('button', { name: /View October/ }).click();
  await expect(metrics).toBeFocused();
  await expect(page).toHaveURL(/\/\?range=2026-10$/);
});

test('月報長條可開月總覽，直接重整指定年月對齊下方日曆，之後能獨立翻月', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 31, 12));
  await page.goto('/reports');
  const chart = page.getByRole('region', { name: 'Monthly Performance', exact: true });
  await expect(chart.getByRole('heading', { name: 'Monthly Performance' })).toBeVisible();
  await chart.locator('.recharts-bar-rectangle path').first().click();
  await expect(page).toHaveURL(/\/\?range=2026-10$/);
  await page.goto('/?range=2025-08');
  const august = page.getByRole('group', { name: 'August 2025', exact: true });
  await expect(august).toBeVisible();
  await page.reload();
  await expect(august).toBeVisible();
  await page.getByRole('button', { name: 'Next month', exact: true }).click();
  await expect(page.getByRole('group', { name: 'September 2025', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Aug 2025', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('窄螢幕報表回撤與單日排行可以分別查閱', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/reports', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Max Drawdown.*View trades/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Max Drawdown' });
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /Best trading day/ })).toBeVisible();
  await page.getByRole('button', { name: /Worst trading day/ }).click();
  await expect(page).toHaveURL(/\/day\/\d{4}-\d\d-\d\d/);
});
