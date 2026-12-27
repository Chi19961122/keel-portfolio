import { readFile } from 'node:fs/promises';
import { chooseInstrument } from './tradeEntry';
import { expect, test, type Page } from '@playwright/test';

const by = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const dial = (page: Page) => page.locator('[data-sol-dial]');
const selected = (page: Page) => page.locator('button[data-date][aria-pressed=true]');
const editor = (page: Page) => page.getByRole('textbox', { name: 'Daily notes' });
const slider = (page: Page) => page.getByRole('slider', { name: 'Month-to-date P&L by day' });
const today = '2026-10-22';

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 22, 12));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(editor(page)).toBeEditable();
});

async function fold(page: Page, day: number) {
  const box = (await dial(page).boundingBox())!;
  const angle = (day - 1) * Math.PI * 2 / 31;
  const r = box.width * 165 / 720;
  return { x: box.x + box.width / 2 + r * Math.sin(angle), y: box.y + box.height / 2 - r * Math.cos(angle) };
}

test('紙片和曲線可預覽，放開才更換編輯器，取消時不會切日', async ({ page }) => {
  await editor(page).fill('Still here');
  const start = await fold(page, 24);
  const end = await fold(page, 30);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 5 });
  await expect(dial(page).locator('strong')).toHaveText('30');
  await expect(selected(page)).toHaveAttribute('data-date', today);
  await expect(editor(page)).toHaveText('Still here');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(dial(page).locator('strong')).toHaveText('22');
  await page.mouse.click(start.x, start.y);
  await expect(selected(page)).toHaveAttribute('data-date', '2026-10-24');
  await expect(editor(page)).not.toBeFocused();
  const chart = (await slider(page).boundingBox())!;
  const dot = slider(page).locator('..').locator('.recharts-reference-dot circle').last();
  const offset = (x: number) => dot.evaluate((node, target) => {
    const box = node.getBoundingClientRect();
    return Math.abs(box.x + box.width / 2 - target);
  }, x);
  await page.mouse.move(chart.x + 1, chart.y + chart.height / 2);
  await page.mouse.down();
  await expect.poll(() => offset(chart.x)).toBeLessThan(1);
  await page.mouse.move(chart.x + chart.width - 1, chart.y + chart.height / 2, { steps: 5 });
  await expect.poll(() => offset(chart.x + chart.width)).toBeLessThan(1);
  await expect(dial(page).locator('strong')).toHaveText('31');
  await expect(selected(page)).toHaveAttribute('data-date', '2026-10-24');
  await page.mouse.up();
  await expect(selected(page)).toHaveAttribute('data-date', '2026-10-31');
  await by(page, 'Today').click();
  await expect(editor(page)).toHaveText('Still here');
  await by(page, 'Write the review for Oct 22, 2026').click();
  await expect(editor(page)).toBeFocused();
});

test('首頁當日交易超過三列時隱藏捲軸，滾輪與鍵盤仍可到最後一筆', async ({ page }) => {
  const list = page.locator('main ul:has(> li > button[data-return-focus^="overview-"])');
  await expect(list).toBeVisible();
  // 固定製造溢位，不依賴示範資料當天的交易筆數。
  await list.evaluate(el => {
    while (el.childElementCount < 5) el.append(el.firstElementChild!.cloneNode(true));
  });
  await expect(list).toHaveCSS('scrollbar-width', 'none');
  await expect(list).toHaveCSS('overflow-y', 'auto');
  await list.hover();
  await page.mouse.wheel(0, 180);
  await expect.poll(() => list.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  const rows = list.getByRole('button');
  await rows.first().focus();
  await rows.nth(-2).focus();
  await page.keyboard.press('Tab');
  await expect(rows.last()).toBeFocused();
  await expect(rows.last()).toBeInViewport({ ratio: 0.95 });
});

test('遮蔽移除數字、金額描述、績效圖表及交易清單，切換版面也一致', async ({ page }) => {
  const day = page.locator('button[data-return-focus="overview-day"]');
  const rows = page.locator('main li button[data-return-focus^="overview-"]');
  await expect(rows.first()).toBeAttached();
  await expect(day.locator('small')).toHaveText(String(await rows.count()));
  await expect(day).toHaveAccessibleDescription(/Oct 22, 2026 · \d+ trades?/);
  await editor(page).fill('Private entry');
  await by(page, 'Hide overview figures').click();
  await expect(day.locator('small')).toHaveCount(0);
  await expect(day).toHaveAccessibleDescription('Oct 22, 2026');
  await expect(page.locator('main data')).toHaveCount(0);
  await expect(page.locator('main [data-tone]')).toHaveCount(0);
  await expect(page.locator('main [aria-label*="$"], main [aria-description*="$"]')).toHaveCount(0);
  await expect(slider(page)).toHaveCount(0);
  await expect(editor(page)).toHaveCount(0);
  await expect(page.getByText('Private entry')).toBeHidden();
  await by(page, 'Show month grid').click();
  await expect(page.locator('main [data-date]')).toHaveCount(31);
  await expect(page.locator('main data')).toHaveCount(0);
  await by(page, 'Show overview figures').click();
  await expect(editor(page)).toHaveText('Private entry');
  await expect(slider(page)).toBeVisible();
  await page.reload();
  await expect(by(page, 'Show calendar dial')).toBeVisible();
  await by(page, 'Show calendar dial').click();
  await expect(dial(page)).toBeVisible();
});

test('選月份支援閏年、焦點返回與同日跨月，空月保留寫字和新增入口', async ({ page }) => {
  const trigger = by(page, 'Choose month');
  await trigger.click();
  await by(page, 'Next year').click();
  await by(page, 'Next year').click();
  await by(page, 'February 2028').click();
  await expect(trigger).toBeFocused();
  await expect(dial(page).locator('button[data-date]')).toHaveCount(29);
  await expect(page.getByRole('region', { name: 'Monthly summary' })).not.toContainText('$0');
  await expect(slider(page)).toHaveCount(0);
  await dial(page).locator('[data-date="2028-02-29"]').click();
  await expect(editor(page)).toBeFocused();
  await editor(page).fill('Leap');
  await expect(by(page, 'Add trade for Feb 29, 2028')).toBeVisible();
  await by(page, 'Next month').click();
  await by(page, 'Previous month').click();
  await expect(selected(page)).toHaveAttribute('data-date', '2028-02-29');
  await expect(editor(page)).toHaveText('Leap');
  await trigger.click();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('每個數字都有可命中的按鈕，窄版、平板及桌面沒有互相遮擋', async ({ page }) => {
  for (const [width, height] of [[320, 675], [390, 844], [768, 1050], [1280, 800], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    await expect.poll(() => dial(page).locator('button[data-date]').evaluateAll((buttons) => buttons.filter((button) => {
      const r = button.getBoundingClientRect();
      return r.width < 24 || r.height < 24 || !button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }).map((b) => b.textContent))).toEqual([]);
    const main = page.getByRole('main');
    expect(await main.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
});

test('直向雙欄的月份貼近日輪，切換方格及連續翻月保留按鈕位置', async ({ page }) => {
  const month = by(page, 'Choose month');
  for (const [width, height] of [[820, 1180], [1024, 1366], [1315, 1410]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    const first = (await month.boundingBox())!;
    const wheel = (await dial(page).boundingBox())!;
    const gap = wheel.y - first.y - first.height;
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(44);
    const stable = async () => {
      const box = (await month.boundingBox())!;
      expect(Math.abs(box.y - first.y)).toBeLessThanOrEqual(1);
    };
    await by(page, 'Show month grid').click();
    await stable();
    for (const days of [30, 31]) {
      await by(page, 'Previous month').click();
      await expect(page.locator('main button[data-date]')).toHaveCount(days);
      await stable();
    }
    await by(page, 'Show calendar dial').click();
    await stable();
    await by(page, 'Today').click();
    await expect(selected(page)).toHaveAttribute('data-date', today);
  }
});

test('畫布無法使用會顯示可鍵盤操作的整月方格', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      value(this: HTMLCanvasElement, ...args: unknown[]) {
        return this.closest('[data-sol-dial]') ? null : Reflect.apply(original, this, args);
      },
    });
  });
  await page.reload();
  await expect(by(page, 'Show calendar dial')).toBeVisible();
  await selected(page).press('ArrowRight');
  await expect(selected(page)).toHaveAttribute('data-date', '2026-10-23');
  await selected(page).press('Enter');
  await expect(editor(page)).toBeFocused();
});

test('五週及六週的完整日曆列高隨視窗調整，頁首選單不與日期重疊', async ({ page }) => {
  await by(page, 'Calendar').click();
  const main = page.getByRole('main');
  const dock = page.getByRole('navigation', { name: 'Main navigation' });
  for (const month of ['10', '09', '08']) {
    if (month !== '10') await by(page, 'Previous month').click();
    const group = main.locator(`button[data-return-focus^="2026-${month}-"]`);
    await expect(group.first()).toBeVisible();
    for (const [width, height] of [[1280, 720], [1366, 768], [1440, 900], [1920, 1080]]) {
      await page.setViewportSize({ width, height });
      // 同一畫面檢查首頁導覽在上，第一天與最後一天都在可視區。
      await expect.poll(async () => {
        const menu = (await dock.boundingBox())!;
        const first = (await group.first().boundingBox())!;
        const end = (await group.last().boundingBox())!;
        return Math.min(first.y - menu.y - menu.height, height - end.y - end.height);
      }).toBeGreaterThanOrEqual(6);
      const last = (await group.last().boundingBox())!;
      expect(last.height).toBeGreaterThanOrEqual(60);
      expect(await group.evaluateAll((cells) =>
        cells.filter((cell) => cell.scrollWidth > cell.clientWidth + 1 || cell.scrollHeight > cell.clientHeight + 1).length,
      )).toBe(0);
    }
  }
});

test.describe('觸控日輪', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('拖曳紙面選日，取消則還原，點圓心直接編輯原稿', async ({ page }) => {
    const start = await fold(page, 24);
    const end = await fold(page, 27);
    const cdp = await page.context().newCDPSession(page);
    const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', at?: { x: number; y: number }) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
    for (const action of ['touchCancel', 'touchEnd'] as const) {
      await touch('touchStart', start);
      await touch('touchMove', end);
      await expect(dial(page).locator('strong')).toHaveText('27');
      await expect(selected(page)).toHaveAttribute('data-date', today);
      await touch(action);
      await expect(selected(page)).toHaveAttribute('data-date', action === 'touchEnd' ? '2026-10-27' : today);
    }
    await by(page, 'Write the review for Oct 27, 2026').tap();
    await expect(editor(page)).toBeFocused();
    await page.keyboard.insertText('記下進場原因');
    await expect(editor(page)).toHaveText('記下進場原因');
  });
});

test('重按所在頁回頁首，保留選日與覆盤。在寬度切換後七個按鍵仍可命中', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  const buttons = nav.getByRole('button');
  await editor(page).fill('不重設這頁的資料');
  for (const width of [1440, 1041, 1040, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 754 });
    await expect.poll(() => buttons.evaluateAll(nodes => nodes.filter(n => {
      const rect = n.getBoundingClientRect();
      return rect.width >= 41 && rect.height >= 44 && n.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    }).length)).toBe(7);
    const menu = (await nav.boundingBox())!;
    if (width >= 1041) expect(menu.y + menu.height).toBeLessThan(95);
    else expect(menu.y).toBeGreaterThan(660);
    const offset = () => page.evaluate(() => window.scrollY + document.querySelector('main')!.scrollTop);
    await page.evaluate(() => {
      window.scrollTo(0, 450);
      document.querySelector('main')!.scrollTop = 450;
    });
    await expect.poll(offset).toBeGreaterThan(100);
    await nav.getByRole('button', { name: 'Dashboard' }).click();
    await expect.poll(offset).toBe(0);
    await expect(editor(page)).toHaveText('不重設這頁的資料');
    await expect(selected(page)).toHaveAttribute('data-date', today);
  }
});

test('空月隱藏時不顯示最近一筆，解除後可跳回所選帳戶的最近交易日', async ({ page }) => {
  await by(page, 'Next month').click();
  const jump = page.getByRole('button', { name: /Go to last trading day/ });
  await expect(jump).toBeVisible();
  const target = await jump.locator('time').getAttribute('datetime');
  expect(target! <= today).toBeTruthy();
  await by(page, 'Hide overview figures').click();
  await expect(jump).toHaveCount(0);
  await by(page, 'Show overview figures').click();
  await jump.click();
  await expect(selected(page)).toHaveAttribute('data-date', target!);
  await expect(selected(page)).toBeFocused();
  await expect(slider(page)).toBeVisible();
});

test('完整月曆點月份可跨年，取消不換月，採用後保留焦點與歷史導覽', async ({ page }) => {
  await by(page, 'Calendar').click();
  const picker = by(page, 'Choose month');
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 820 });
    await picker.click();
    await by(page, 'Next year').click();
    await page.keyboard.press('Escape');
    await expect(picker).toBeFocused();
    await expect(picker).toHaveText('October 2026');
    await picker.click();
    await by(page, 'Next year').click();
    await by(page, 'Next year').click();
    await by(page, 'February 2028').click();
    await expect(picker).toBeFocused();
    await expect(page.locator('button[data-return-focus="2028-02-29"]')).toBeVisible();
    await expect(page.locator('button[data-return-focus="2028-02-30"]')).toHaveCount(0);
    await by(page, 'Today').click();
    await expect(picker).toHaveText('October 2026');
  }
});

test('交易結果可一按切換，保留其他搜尋條件，重新按下及清除可以復原', async ({ page }) => {
  await by(page, 'Trade Log').click();
  const main = page.getByRole('main');
  const losses = by(page, 'Losing trades');
  const wins = by(page, 'Winning trades');
  const flat = by(page, 'Break-even trades');
  const count = async (node: typeof losses) => Number((await node.getAttribute('aria-description'))!.match(/\d+/)![0]);
  await expect(losses).toBeEnabled();
  const all = await Promise.all([count(wins), count(flat), count(losses)]);
  const rows = main.locator('tbody tr');
  const original = await rows.count();
  expect(all[2]).toBeGreaterThan(0);
  await losses.click();
  await expect(losses).toHaveAttribute('aria-pressed', 'true');
  await expect(rows).toHaveCount(Math.min(20, all[2]));
  expect((await rows.allTextContents()).every(text => text.includes('-$'))).toBe(true);
  await wins.click();
  await expect(losses).toHaveAttribute('aria-pressed', 'false');
  await expect(rows).toHaveCount(Math.min(20, all[0]));
  expect((await rows.allTextContents()).every(text => text.includes('+$'))).toBe(true);
  expect(await Promise.all([count(wins), count(flat), count(losses)])).toEqual(all);
  await wins.click();
  await expect(rows).toHaveCount(original);
  const search = main.locator('input[type=search], input[type=text], input:not([type])').first();
  await search.fill('MES');
  await losses.click();
  await page.setViewportSize({ width: 360, height: 720 });
  await expect(losses).toHaveAttribute('aria-pressed', 'true');
  await losses.click();
  await expect(main.locator('input[type=search], input[type=text], input:not([type])').first()).toHaveValue('MES');
  await by(page, 'Clear filters').click();
  await expect(losses).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => count(losses)).toBe(all[2]);
});

test('手機筆記先選週內日期，第一篇儲存不推移游標，搜尋一次就能輸入', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 760 });
  await by(page, 'Journal').click();
  const main = page.getByRole('main');
  const writer = main.getByRole('textbox', { name: 'Daily notes' });
  const day = (iso: string) => main.locator(`[data-return-focus="day-${iso}"]`);
  await expect(main.getByRole('searchbox')).toHaveCount(0);
  await day('2026-10-22').click();
  await expect(writer).toBeFocused();
  await writer.fill('Afternoon review');
  const y = (await writer.boundingBox())!.y;
  await expect(day('2026-10-22')).toHaveAttribute('data-recorded', 'true');
  await expect(writer).toBeFocused();
  expect(Math.abs((await writer.boundingBox())!.y - y)).toBeLessThan(2);
  await by(page, 'Previous week').click();
  await expect(day('2026-10-15')).toBeVisible();
  await expect(writer).toHaveText('Afternoon review');
  await by(page, 'Next week').click();
  await expect(day('2026-10-22')).toHaveAttribute('aria-pressed', 'true');
  const search = main.getByRole('searchbox');
  expect((await search.boundingBox())!.width).toBeLessThan(52);
  await search.click();
  await expect.poll(async () => (await search.boundingBox())!.width).toBeGreaterThan(100);
  await expect(search).toBeFocused();
  await search.fill('Afternoon');
  await expect(main.locator('mark')).toHaveText('Afternoon');
  await by(page, 'Clear search').click();
  await by(page, 'Close journal search').click();
  await day('2026-10-22').click();
  await expect(writer).toHaveText('Afternoon review');
});

test('筆記翻月獨立於日輪，閏日點開可直接寫，縮回一週與切換尺寸都不丟內容', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 770 });
  await by(page, 'Journal').click();
  await by(page, 'Show month').click();
  await expect(by(page, 'Show week')).toBeFocused();
  await by(page, 'Choose month').click();
  await by(page, 'Next year').click();
  await by(page, 'Next year').click();
  await by(page, 'February 2028').click();
  const writer = page.getByRole('textbox', { name: 'Daily notes' });
  await page.locator('[data-return-focus="day-2028-02-29"]').click();
  await expect(writer).toBeFocused();
  await expect(by(page, 'Show month')).toBeVisible();
  await page.keyboard.insertText('Leap day');
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(writer).toHaveText('Leap day');
  await expect(by(page, 'Choose month')).toHaveText('February 2028');
  await by(page, 'Choose month').click();
  await by(page, 'May 2028').click();
  await expect(writer).toHaveText('Leap day');
  await by(page, 'Dashboard').click();
  await expect(selected(page)).toHaveAttribute('data-date', today);
  await by(page, 'Journal').click();
  await expect(by(page, 'Choose month')).toHaveText('February 2028');
  await expect(writer).toHaveText('Leap day');
});

test('設定用同一張日夜預覽，切換主題保留操作中的面板與帳戶', async ({ page }) => {
  await by(page, 'Settings').click();
  const main = page.getByRole('main');
  const themes = main.getByRole('group', { name: 'Theme', exact: true });
  await by(page, 'Trade data import & export').click();
  const title = main.getByRole('heading', { name: 'Trade data import & export' });
  await expect(title).toBeVisible();
  const account = main.locator('button[aria-haspopup="listbox"]').first();
  const label = await account.innerText();
  await themes.getByRole('button', { name: 'Dark' }).click();
  await expect(title).toBeVisible();
  await expect(account).toHaveText(label);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(themes.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
  await themes.getByRole('button', { name: 'Light' }).click();
  await page.setViewportSize({ width: 1130, height: 800 });
  await expect(themes.getByRole('button', { name: 'Light' })).toHaveAttribute('aria-pressed', 'true');
});

test('搜尋帳戶不改選取，清除保留焦點，唯一一筆可直接按 Enter', async ({ page }) => {
  const trigger = page.locator('header button[aria-expanded]').first();
  const account = await trigger.getAttribute('aria-label');
  const query = page.getByRole('searchbox', { name: 'Search accounts' });
  await trigger.click();
  await query.fill('zzzNoMatches');
  await expect(page.getByText('No matching accounts')).toBeVisible();
  await query.press('Escape');
  await expect(query).toBeFocused();
  await expect(query).toHaveValue('');
  await query.fill('Ａｐｅｘ');
  await expect(page.getByRole('button', { name: /^Only Apex/ })).toHaveCount(2);
  await query.press('Enter');
  await expect(trigger).toHaveAttribute('aria-label', account!);
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await query.fill('Lucid');
  await expect(page.getByRole('button', { name: /^Only Lucid/ })).toHaveCount(1);
  await query.press('Enter');
  await expect(trigger).toHaveAttribute('aria-label', /Lucid/);
  await expect(trigger).toBeFocused();
  await page.setViewportSize({ width: 360, height: 740 });
  await trigger.click();
  await expect(query).toHaveValue('');
  const sheet = page.getByRole('dialog');
  const top = (await sheet.boundingBox())!.y;
  await query.fill('Tradeify');
  expect(Math.abs((await sheet.boundingBox())!.y - top)).toBeLessThan(1);
  await page.keyboard.press('Escape');
  await expect(query).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(trigger).toHaveAttribute('aria-label', /Lucid/);
});

for (const width of [1280, 320]) {
  test(`${width}px 連按價格與口數，試算不重扣費，Enter 不會儲存`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await by(page, 'Trade Log').click();
    await page.getByRole('button', { name: /^(?:\+ )?Add trade$/i }).click();
    const form = page.getByRole('dialog', { name: 'Add Trade' });
    await chooseInstrument(form, '6E');
    const entry = form.locator('[data-trade-field=entry]');
    const exit = form.locator('[data-trade-field=exit]');
    const qty = form.locator('[data-trade-field=qty]');
    const fee = form.locator('[data-trade-field=charges]');
    const up = by(page, 'Increase quantity');
    const down = by(page, 'Decrease quantity');
    await entry.fill('1.10000');
    await entry.press('Enter');
    await expect(exit).toBeFocused();
    await exit.fill('1.10005');
    await exit.press('Enter');
    await expect(qty).toBeFocused();
    await expect(down).toBeDisabled();
    await up.click();
    await expect(qty).toHaveValue('2');
    await expect(form.getByText('+$3.94', { exact: true })).toBeVisible();
    await expect(form.getByText('Gross +$12.50 · Fees $8.56')).toBeVisible();
    await qty.press('Enter');
    await expect(fee).toBeFocused();
    await fee.fill('1.25');
    await fee.press('Enter');
    await expect(form.getByText('+$11.25', { exact: true })).toBeVisible();
    await down.click();
    await expect(form.getByText('+$5.00', { exact: true })).toBeVisible();
    await qty.fill('1.5');
    await expect(up).toBeDisabled();
    await expect(down).toBeDisabled();
    await expect(by(page, 'Save')).toHaveAttribute('aria-disabled', 'true');
    expect(await form.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  });
}

test('下拉把手接受取消和短拖，放棄前仍保留表單與焦點', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await by(page, 'Trade Log').click();
  await page.getByRole('button', { name: /^(?:\+ )?Add trade$/i }).click();
  const form = page.getByRole('dialog', { name: 'Add Trade' });
  const entry = form.locator('[data-trade-field=entry]');
  await entry.fill('115.25');
  const handle = form.locator('[data-sheet-pull]');
  await expect(form).toHaveCSS('transition-property', 'none');
  const touch = await page.context().newCDPSession(page);
  const pull = async (offset: number, cancel = false) => {
    await form.evaluate(node => node.scrollTop = 0);
    const rect = (await handle.boundingBox())!;
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + offset }] });
    await touch.send('Input.dispatchTouchEvent', { type: cancel ? 'touchCancel' : 'touchEnd', touchPoints: [] });
  };
  await pull(125, true);
  await expect(form).not.toHaveAttribute('data-pulling', '');
  await pull(34);
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await pull(125);
  await expect(by(page, 'Keep editing')).toBeFocused();
  await by(page, 'Keep editing').click();
  await expect(entry).toHaveValue('115.25');
  await entry.fill('');
  await pull(125);
  await expect(form).toHaveCount(0);
});

test('空白匯入直接接收貼上，解析後縮小來源並保留逐列選取', async ({ page }) => {
  await by(page, 'Trade Log').click();
  await by(page, 'Paste Import').click();
  const dialog = page.getByRole('dialog');
  const raw = dialog.getByRole('textbox');
  await expect(raw).toBeFocused();
  await expect(dialog.getByRole('button', { name: /Close|Cancel/ })).toHaveCount(1);
  await expect(raw).toHaveCSS('transition-property', 'none');
  const before = (await raw.boundingBox())!.height;
  const source = ['PaperLab', 'FIXTURE-TWO', 'MNQ', '2026/2/3 11:00:00', '2026/2/3 11:30:00', 'short', 3, 250, 248, '9.00', '3.00'].join('\t');
  await raw.fill(source);
  await expect(dialog.getByRole('checkbox')).toBeChecked();
  await expect(raw).toHaveValue(source);
  expect((await raw.boundingBox())!.height).toBeLessThan(before);
  await dialog.getByRole('checkbox').uncheck();
  await page.setViewportSize({ width: 320, height: 710 });
  await expect(dialog.getByRole('checkbox')).not.toBeChecked();
  await expect(by(page, 'Import 0 trades')).toBeDisabled();
  await raw.fill('');
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await expect(raw).toBeFocused();
});

test('登入前可換日夜及語言且不清欄位，登入後維持同一個主題', async ({ page }) => {
  await by(page, 'User menu · KD').click();
  await by(page, 'Log Out').click();
  await page.setViewportSize({ width: 360, height: 800 });
  const form = page.locator('form');
  const email = form.locator('input[type=email]');
  const password = form.locator('input[type=password]');
  await email.fill('sol-preview@example.invalid');
  await password.fill('Sample-only');
  await by(page, 'Toggle theme').click();
  await by(page, '繁體中文').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(by(page, '深色模式')).toHaveAttribute('aria-pressed', 'true');
  await expect(email).toHaveValue('sol-preview@example.invalid');
  await expect(password).toHaveValue('Sample-only');
  await expect(form.getByRole('heading', { name: '登入' })).toBeVisible();
  await by(page, '登入').click();
  await expect(page.locator('header nav')).toBeVisible();
  await expect(by(page, '深色模式')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('main h1')).toContainText('總覽');
});

test('月報打平與一分錢也能直接點選，鍵盤移動可讀出原值並返回月份', async ({ page }) => {
  await by(page, 'Trade Log').click();
  await by(page, 'Paste Import').click();
  const form = page.getByRole('dialog');
  await form.getByRole('textbox').fill([
    ['PaperLab', 'FIXTURE-THREE', 'MES', '2026/4/7 09:00:00', '2026/4/7 09:15:00', 'short', 2, 400, 399.75, '0.00', '2.50'].join('\t'),
    ['PaperLab', 'FIXTURE-THREE', 'MES', '2026/5/5 10:00:00', '2026/5/5 10:15:00', 'long', 2, 500, 500.25, '+0.01', '2.49'].join('\t'),
  ].join('\n'));
  await expect(form.getByRole('checkbox')).toHaveCount(2);
  await form.getByRole('combobox').click();
  await page.getByRole('option', { name: /Apex 50K #1/ }).click();
  await by(page, 'Import 2 trades').click();
  await expect(form).toBeHidden();
  await by(page, 'Reports').click();
  const chart = page.getByRole('region', { name: 'Monthly Performance', exact: true });
  const apr = chart.getByRole('button', { name: 'April 2026', exact: true });
  const may = chart.getByRole('button', { name: 'May 2026', exact: true });
  const oct = chart.getByRole('button', { name: 'October 2026', exact: true });
  await expect(chart.locator('.recharts-reference-dot circle')).toHaveCount(2);
  await expect(oct).toHaveAttribute('tabindex', '0');
  await oct.press('Home');
  await expect(apr).toBeFocused();
  await expect(chart.locator('summary')).toContainText('$0.00');
  await apr.press('ArrowRight');
  await expect(may).toBeFocused();
  await expect(chart.locator('summary')).toContainText('+$0.01');
  await may.press('Enter');
  await expect(page).toHaveURL(/\/\?range=2026-05$/);
  await page.goBack();
  await page.setViewportSize({ width: 320, height: 740 });
  await apr.click({ position: { x: 8, y: 65 } });
  await expect(page).toHaveURL(/\/\?range=2026-04$/);
});

test('最佳和最差日的金額與箭頭在不同寬度維持同列', async ({ page }) => {
  await by(page, 'Reports').click();
  const best = page.getByRole('button', { name: /^Best trading day/ });
  const worst = page.getByRole('button', { name: /^Worst trading day/ });
  for (const width of [320, 540, 640, 1081, 1440]) {
    await page.setViewportSize({ width, height: 810 });
    for (const day of [best, worst]) {
      const text = (await day.locator('span').boundingBox())!;
      const icon = (await day.locator('svg').boundingBox())!;
      expect(icon.x).toBeGreaterThan(text.x + text.width);
      expect(Math.abs(icon.y + icon.height / 2 - (text.y + text.height / 2))).toBeLessThan(1);
    }
    expect(await page.locator('main').evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  }
});

test('公開 README 的桌機與手機儀表板截圖可解碼且尺寸正確', async ({ page }) => {
  const root = new URL('../../', import.meta.url);
  const readme = await readFile(new URL('README.md', root), 'utf8');
  for (const [name, width, height] of [['dashboard.png', 1440, 960], ['phone-dashboard.png', 390, 844]] as const) {
    const path = 'docs/screenshots/' + name;
    expect(readme).toContain(path);
    const png = await readFile(new URL(path, root), 'base64');
    const dimensions = await page.evaluate(async (payload) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + payload;
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    }, png);
    expect(dimensions, name).toEqual([width, height]);
  }
});
