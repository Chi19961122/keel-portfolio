import { chooseInstrument } from './tradeEntry';
import { expect, test, type Page } from '@playwright/test';

test('外部字型沒有回應時，點日後照常輸入，不會被樣式表擋住', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 22, 13));
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route('https://fonts.googleapis.com/**', async (route) => {
    await pending;
    await route.fulfill({ contentType: 'text/css', body: '' });
  });
  try {
    await page.goto('/', { waitUntil: 'commit' });
    const day = page.getByRole('button', { name: /^(Day )?5(:|, no trades)/ });
    await expect(day).toBeVisible();
    await day.click();
    const notes = page.getByRole('textbox', { name: 'Daily notes' });
    await expect(notes).toBeFocused();
    await page.keyboard.insertText('測試輸入');
    await expect(notes).toContainText('測試輸入');
  } finally {
    release();
  }
});

test('六週的月份在手機首屏仍可寫字，短螢幕也能按新增，點日後焦點在底欄上方', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 7, 14, 12));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const last = page.locator('button[data-date="2026-08-31"]');
  const notes = page.getByRole('textbox', { name: 'Daily notes' });
  const add = page.getByRole('button', { name: /Add trade for Aug/ });
  await expect(last).toBeVisible();
  await expect(notes).toBeEditable();
  const bottom = async () => (await page.getByRole('navigation', { name: 'Main navigation' }).boundingBox())!.y;
  const rect = (await notes.boundingBox())!;
  expect(rect.y + 32).toBeLessThanOrEqual(await bottom());
  await page.setViewportSize({ width: 320, height: 675 });
  const hit = (await add.boundingBox())!;
  expect(hit.y + hit.height).toBeLessThanOrEqual(await bottom());
  await last.click();
  await expect(notes).toBeFocused();
  await expect.poll(async () => {
    const box = (await notes.boundingBox())!;
    return (await bottom()) - box.y - box.height;
  }).toBeGreaterThanOrEqual(-1);
});

test.describe('首屏單點覆盤', () => {
  test.use({ hasTouch: true });
  for (const [width, height] of [[320, 568], [390, 844], [844, 390]]) {
    test(`${width} × ${height} 免捲動選日，縮短可視高度後仍看得到輸入行`, async ({ page }) => {
      await page.clock.setFixedTime(new Date(2026, 7, 14, 12));
      await page.setViewportSize({ width, height });
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      const day = page.locator('main button[data-date="2026-08-01"]');
      const notes = page.getByRole('textbox', { name: 'Daily notes' });
      await expect(day).toBeInViewport({ ratio: 1 });
      const cell = (await day.boundingBox())!;
      // 直接按螢幕座標，避免 locator.tap 的自動捲動掩蓋首屏遮擋問題。
      await page.touchscreen.tap(cell.x + cell.width / 2, cell.y + cell.height / 2);
      await expect(notes).toBeFocused({ timeout: 3000 });
      await page.keyboard.insertText('先等訊號');
      await expect(notes).toContainText('先等訊號');
      const lineVisible = () => notes.evaluate((el) => {
        const { left, top } = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(left + 12, top + 16));
      });
      await expect.poll(lineVisible).toBe(true);
      // 模擬可視區被鍵盤壓縮，保留同一個焦點、游標與已輸入內容。
      await page.setViewportSize({ width, height: Math.round(height * 0.6) });
      await expect.poll(lineVisible, { timeout: 2000 }).toBe(true);
      await expect(notes).toBeFocused();
      await page.keyboard.insertText('，再進場');
      await expect(notes).toContainText('先等訊號，再進場');
    });
  }

  test('只有可視區縮小時，長篇覆盤保留末行與游標，離開後釋放頁尾空間', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 7, 14, 12));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Journal', exact: true }).tap();
    const notes = page.getByRole('textbox', { name: 'Daily notes' });
    await notes.tap();
    await expect(notes).toBeFocused();
    for (let i = 1; i <= 12; i++) {
      await page.keyboard.insertText(`第${i}行`);
      if (i < 12) await page.keyboard.press('Enter');
    }
    const caretY = () => notes.evaluate((el) => {
      const selection = window.getSelection();
      if (!selection?.rangeCount || !el.contains(selection.focusNode)) return -1;
      const rect = selection.getRangeAt(0).getBoundingClientRect();
      return rect.height ? rect.bottom : -1;
    });
    const contentHeight = () => page.locator('main').evaluate((el) => el.scrollHeight);
    const height = await contentHeight();
    // 模擬裝置只改變 visualViewport，頁面的排版高度與捲動區高度仍維持原值。
    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Object.defineProperty(viewport, 'height', { value: 410, configurable: true });
      viewport.dispatchEvent(new Event('resize'));
    });
    await expect.poll(async () => {
      const y = await caretY();
      return y > 56 && y <= 410;
    }).toBe(true);
    await page.keyboard.insertText('續寫');
    await expect(notes).toContainText('第12行續寫');
    await notes.blur();
    await expect.poll(contentHeight).toBe(height);
  });
});

test('窄螢幕的長金額從符號到分保留同一行，月、日和逐筆都不截斷', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 22, 12));
  await page.setViewportSize({ width: 320, height: 675 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Add trade for Oct 22/ }).click();
  const form = page.getByRole('dialog');
  await chooseInstrument(form, '6E');
  const fields = form.locator('input[type="number"]');
  await form.getByRole('button', { name: 'Adjust net P&L and fees' }).click();
  for (const [i, value] of ['1.1', '1.2', '1', '-1234567890.99'].entries()) await fields.nth(i).fill(value);
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(form).toBeHidden();
  const row = page.getByRole('region', { name: 'Oct 22, 2026' });
  await expect(row.getByText('-$1,234,567,890.99', { exact: true }).first()).toBeVisible();
  for (const width of [320, 360, 390, 768, 901, 1366]) {
    await page.setViewportSize({ width, height: 810 });
    const amounts = page.locator('main section').first().locator('data').or(row.locator('data'));
    expect(await amounts.count()).toBeGreaterThanOrEqual(3);
    const broken = await amounts.evaluateAll((items) => items.filter((node) => {
      const rect = node.getBoundingClientRect();
      return rect.height > parseFloat(getComputedStyle(node).fontSize) * 1.8 ||
        rect.left < 0 || rect.right > innerWidth || node.scrollWidth > node.clientWidth + 1;
    }).map((node) => node.textContent));
    expect(broken, String(width)).toEqual([]);
  }
});

test.describe('台北時間的新交易', () => {
  test.use({ timezoneId: 'Asia/Taipei' });
  test('首頁同日清單與表單顯示同一個本地平倉時間', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-22T12:00:00+08:00'));
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Add trade for Oct 22/ }).click();
    const form = page.getByRole('dialog');
    await chooseInstrument(form, '6E');
    const fields = form.locator('input[type="number"]');
    await fields.nth(0).fill('1.10000');
    await fields.nth(1).fill('1.10005');
    await fields.nth(2).fill('1');
    await form.getByRole('button', { name: 'Time', exact: true }).click();
    await form.locator('input[type=time]').first().fill('09:15');
    await form.locator('input[type=time]').last().fill('09:38');
    await form.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(form).toBeHidden();
    const row = page.getByRole('region', { name: 'Oct 22, 2026' }).getByRole('listitem').filter({ hasText: '6E' }).first();
    await expect(row.locator('time')).toContainText('09:38');
    await expect(row.locator('time')).toHaveAttribute('datetime', /T01:38:/);
  });
});

// 使用瀏覽器實際解析的 tokens，包含 RGB、別名與主題覆寫。
async function contrast(page: Page) {
  return page.evaluate(() => {
    const probe = document.createElement('span');
    // 全域減少動態仍會保留極短過渡。取樣時要讀取終值。
    probe.style.transitionProperty = 'none';
    document.body.append(probe);
    const luminance = (token: string) => {
      if (!getComputedStyle(probe).getPropertyValue('--' + token)) throw new Error('Missing token ' + token);
      probe.style.color = `var(--${token})`;
      const [r, g, b] = getComputedStyle(probe).color.match(/[\d.]+/g)!.map((x) => {
        const n = Number(x) / 255;
        return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const samples: { name: string; ratio: number; min: number }[] = [];
    const check = (text: string, bg: string, min = 4.5) => {
      const a = luminance(text);
      const b = luminance(bg);
      samples.push({ name: text + '/' + bg, ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), min });
    };
    for (const bg of ['bg', 'card', 'pill']) {
      for (const text of ['ink', 'sub', 'green', 'red', 'brand', 'amber', 'warm']) check(text, bg);
      check('icon', bg, 3);
    }
    for (const name of ['long-badge', 'short-badge', 'tint-green', 'tint-red']) check(name + '-ink', name + '-bg');
    check('brand-fill-ink', 'brand-fill');
    check('card', 'red', 3);
    probe.remove();
    return samples;
  });
}

test('日夜主題的損益、次要文字、選取與圖示均維持足夠對比', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const theme = page.getByRole('button', { name: 'Toggle theme' });
  await expect(theme).toBeVisible();
  for (const value of ['light', 'dark']) {
    if (value === 'dark') await theme.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', value);
    for (const { name, ratio, min } of await contrast(page)) {
      expect(ratio, value + ' ' + name).toBeGreaterThanOrEqual(min);
    }
  }
});
