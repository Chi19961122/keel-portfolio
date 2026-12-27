import { test, expect, type Page } from '@playwright/test';

const byName = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const date = (page: Page, n: number) =>
  page.getByRole('button', { name: new RegExp(`^(Day )?${n}(:|, no trades)`) });
const notes = (page: Page) => page.getByRole('textbox', { name: 'Daily notes' });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 22, 13));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
});

for (const width of [1366, 320]) {
  test(`週報直寫 · ${width}px 的最佳與最差交易各自保留筆記、日期與焦點`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await byName(page, 'Reports').click();
    const week = page.getByRole('region', { name: 'Weekly Review' });
    const best = week.getByRole('button', { name: /^Best trade ·/ });
    const worst = week.getByRole('button', { name: /^Worst trade ·/ });
    const period = await week.getByText(/2026-10-12 – 2026-10-18/).innerText();
    const dialog = page.getByRole('dialog');
    const entry = dialog.getByRole('textbox', { name: 'Trade notes' });
    for (const [button, text] of [[best, '等到訊號'], [worst, '太早進場']] as const) {
      await expect(button).toBeVisible();
      await expect(button).toHaveAccessibleDescription(/2026-10-1[2-8]/);
      const amount = await button.locator('data').innerText();
      await button.click();
      await expect(entry).toBeEditable();
      await expect(entry).toBeFocused();
      await expect(dialog).toContainText(amount);
      await expect(entry).not.toContainText('等到訊號');
      await page.keyboard.insertText(text);
      await expect(entry).toContainText(text);
      if (width === 320) {
        const main = page.getByRole('main');
        const initialScroll = await main.evaluate(el => el.scrollTop);
        await page.setViewportSize({ width, height: 284 });
        await expect.poll(() => entry.evaluate(el => {
          const selection = getSelection();
          const cursor = selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : null;
          return !!cursor?.height && el.contains(document.elementFromPoint(cursor.left - 1, cursor.top + cursor.height / 2));
        })).toBe(true);
        expect(await main.evaluate(el => el.scrollTop)).toBe(initialScroll);
        await page.setViewportSize({ width, height: 800 });
      }
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(button).toBeFocused();
      await expect(week).toContainText(period);
    }
    await best.press('Enter');
    await expect(entry).toBeFocused();
    await expect(entry).toContainText('等到訊號');
    await page.keyboard.insertText('才進場');
    await expect(entry).toContainText('等到訊號才進場');
    await page.keyboard.press('Escape');
    await expect(best).toBeFocused();
    expect(await week.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await byName(page, 'ZH').click();
    await expect(page.getByRole('button', { name: /^最佳交易 ·/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^最差交易 ·/ })).toBeVisible();
  });
}

test('首頁交易列直寫後，關閉筆記回到同一筆交易', async ({ page }) => {
  const row = page.locator('main li button[data-return-focus^="overview-"]').first();
  await row.click();
  const entry = page.getByRole('dialog').getByRole('textbox', { name: 'Trade notes' });
  await expect(entry).toBeEditable();
  await expect(entry).toBeFocused();
  await page.keyboard.insertText('有按計畫離場');
  await expect(entry).toContainText('有按計畫離場');
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
  await row.click();
  await expect(entry).toContainText('有按計畫離場');
  await page.keyboard.press('Escape');
});

test('平台、標籤與資料匯出用圖示操作，手機可直接選日夜景與回到原圖示', async ({ page }) => {
  await byName(page, 'Settings').click();
  const main = page.getByRole('main');
  const nav = main.getByRole('navigation', { name: 'Settings' });
  const controls = nav.getByRole('button');
  await expect(controls).toHaveCount(5);
  for (const button of await controls.all()) {
    await expect(button).toHaveText('');
    await expect(button.locator('svg')).toBeVisible();
    await expect(button).toHaveAccessibleName(/.+/);
  }
  const addPlatform = byName(page, '+ Add platform');
  await expect(addPlatform).toBeInViewport({ ratio: 1 });
  expect((await nav.boundingBox())!.y).toBeLessThan((await addPlatform.boundingBox())!.y);
  expect((await main.getByRole('group', { name: 'Apex Trader Funding', exact: true }).boundingBox())!.width)
    .toBeGreaterThan((await main.boundingBox())!.width * 0.32);
  await byName(page, '+ Add platform').click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true })).toHaveText('');
  await page.keyboard.press('Escape');
  await byName(page, 'Full Data Export').click();
  await expect(byName(page, 'Export all data')).toHaveText('');
  await page.setViewportSize({ width: 320, height: 710 });
  const themes = main.getByRole('group', { name: 'Theme', exact: true });
  for (const [label, value] of [['Dark', 'dark'], ['Light', 'light']]) {
    const option = themes.getByRole('button', { name: label });
    await expect(option).toHaveText('');
    await option.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', value);
    await expect(option).toHaveAttribute('aria-pressed', 'true');
  }
  const tags = main.getByRole('button', { name: /^Strategies/ });
  await tags.click();
  await expect(page.getByRole('dialog', { name: 'Strategies' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tags).toBeFocused();
  expect(await main.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});

test('報表可直接選星期並核對資料表，不依賴滑鼠提示框', async ({ page }) => {
  await byName(page, 'Reports').click();
  const chart = page.getByRole('region', { name: 'Win Rate by Weekday' });
  const slider = chart.getByRole('slider');
  const bars = chart.locator('.recharts-bar-rectangle path');
  await expect(bars.first()).toBeAttached();
  const chartNode = await chart.locator('svg.recharts-surface').elementHandle();
  const highlighted = () => bars.evaluateAll(nodes => nodes.map(node => getComputedStyle(node))
    .filter(css => css.fill.includes('paper-focus') && css.fillOpacity === '1').length);
  await slider.press('ArrowRight');
  await expect.poll(highlighted).toBe(1);
  await byName(page, 'Previous week').click();
  expect(await chartNode!.evaluate(node => node.isConnected)).toBe(true);
  await slider.press('Home');
  await expect(slider).toHaveAttribute('aria-valuetext', /^Sun · /);
  await slider.press('End');
  const selected = await slider.getAttribute('aria-valuetext');
  expect(selected).toMatch(/^Sat · /);
  const summary = chart.locator('summary');
  await expect(summary).toContainText('Sat');
  await summary.click();
  await expect(chart.locator('dd').last()).toHaveText(selected!.split(' · ')[1]);
  await page.setViewportSize({ width: 320, height: 720 });
  await slider.click({ position: { x: 2, y: 30 } });
  await expect(summary).toContainText('Sun');
  await expect(page.locator('main [title]')).toHaveCount(0);
});

test('週回顧呈現七天的分位損益，切週、點日寫覆盤和返回都對齊', async ({ page }) => {
  await byName(page, 'Reports').click();
  const week = page.getByRole('region', { name: 'Weekly Review' });
  const days = week.getByRole('group', { name: 'Daily P&L', exact: true });
  const cells = days.getByRole('button');
  await expect(cells).toHaveCount(7);
  await expect(cells.first()).toHaveAttribute('data-date', '2026-10-12');
  await expect(cells.last()).toHaveAttribute('data-date', '2026-10-18');
  const amounts = await days.locator('data').evaluateAll((nodes: HTMLDataElement[]) => nodes.map((n) => n.value));
  expect(amounts.length).toBeGreaterThan(0);
  const cents = amounts.reduce((sum, amount) => sum + Math.round(Number(amount) * 100), 0);
  expect(Math.round(Number(await week.locator('dd data').getAttribute('value')) * 100)).toBe(cents);
  await week.getByRole('button', { name: 'Previous week' }).click();
  await expect(cells.first()).toHaveAttribute('data-date', '2026-10-05');
  await page.setViewportSize({ width: 320, height: 710 });
  expect(await days.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expect(cells.last()).toBeInViewport({ ratio: 1 });
  await cells.last().click();
  await expect(page).toHaveURL(/\/day\/2026-10-11$/);
  await expect(notes(page)).toBeEditable();
  await page.goBack();
  await expect(cells.last()).toHaveAttribute('data-date', '2026-10-11');
  await expect(cells.last()).toBeFocused();
  await expect(week.locator('[title]')).toHaveCount(0);
});

test('權益曲線直接逐筆查日期與累計，鍵盤首尾對齊完整明細，繁中座標無英文殘留', async ({ page }) => {
  const curve = page.getByRole('region', { name: 'Equity Curve' });
  const slider = curve.getByRole('slider', { name: 'Cumulative P&L', exact: true });
  await expect(slider).toBeVisible();
  const count = await slider.getAttribute('max');
  const last = await slider.getAttribute('aria-valuetext');
  expect(last).toContain('#' + count);
  await slider.press('Home');
  await expect(slider).toHaveAttribute('aria-valuetext', /Start of period.*\$0\.00/);
  await slider.press('ArrowRight');
  const first = await slider.getAttribute('aria-valuetext');
  expect(first).toMatch(/^#1\b.*2026-10-\d\d/);
  const history = curve.getByRole('button', { name: 'Equity history' });
  await expect(history).toHaveText('');
  await history.click();
  const dialog = page.getByRole('dialog');
  const firstTrade = dialog.getByRole('listitem').first();
  const amount = (await firstTrade.innerText()).match(/[+-]?\$[0-9,]+\.\d\d/g)![1];
  expect(first).toContain(amount);
  expect(last).toContain(await dialog.locator('output').innerText());
  await page.keyboard.press('Escape');
  await slider.press('End');
  await expect(slider).toHaveAttribute('aria-valuetext', last!);
  await page.setViewportSize({ width: 320, height: 710 });
  await slider.click({ position: { x: 1, y: 50 } });
  expect(Number(await slider.inputValue())).toBeLessThan(2);
  await byName(page, 'ZH').click();
  await expect(page.locator('svg').filter({ hasText: '獲利因子' }).first()).toBeVisible();
  await expect(page.locator('svg').filter({ hasText: 'Profit Factor' })).toHaveCount(0);
});

test('日誌第一筆自動儲存後仍能接著打字，點左欄空白日可直接寫另一筆', async ({ page }) => {
  await byName(page, 'Journal').click();
  await expect(notes(page)).toBeEditable();
  await notes(page).fill('Check the first bar');
  await expect(page.getByText('1 day · 1 entry')).toBeVisible();
  await expect(notes(page)).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' before trading.');
  await page.getByRole('button', { name: '2026-10-04', exact: true }).click();
  await expect(notes(page)).toBeFocused();
  await expect(notes(page)).toBeEmpty();
  await page.keyboard.type('No rush.');
  await byName(page, 'Patient').click();
  await expect(page.getByText('2 days · 2 entries')).toBeVisible();
  await expect(page.getByText('Check the first bar before trading.')).toBeVisible();
  await page.getByRole('searchbox').fill('No rush.');
  await expect(page.locator('mark')).toHaveText('No rush.');
  await byName(page, 'Clear search').click();
  await expect(page.getByRole('searchbox')).toBeFocused();
  await expect(page.getByRole('main').getByRole('tab', { selected: true })).toHaveText('');
});

test('手機交易筆記一打開就能寫，三個頁籤與格式工具不靠提示文字', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await byName(page, 'Trade Log').click();
  await page.getByRole('button', { name: 'Open journal' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('textbox', { name: 'Trade notes' })).toBeEditable();
  for (const name of ['Notes', 'Entry/Exit', 'Emotions']) {
    const tab = dialog.getByRole('tab', { name });
    await expect(tab).toHaveText('');
    await expect(tab.locator('svg')).toBeVisible();
  }
  await expect(dialog.locator('button[title]')).toHaveCount(0);
});

test('完整月曆點日可直接寫、放大和返回，方向鍵與日期焦點仍可用', async ({ page }) => {
  await byName(page, 'Calendar').click();
  await date(page, 22).click();
  await expect(page).toHaveURL(/\/day\/2026-10-22/);
  await expect(notes(page)).toBeFocused();
  await page.keyboard.type('One plan.');
  await byName(page, 'Calm').click();
  await byName(page, 'Write daily summary').click();
  const popup = page.getByRole('dialog');
  await expect(popup.getByRole('textbox', { name: 'Daily notes' })).toHaveText('One plan.');
  await expect(popup.getByRole('button', { name: 'Calm' })).toHaveAttribute('aria-pressed', 'true');
  await popup.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(popup).toBeHidden();
  await expect(notes(page)).toHaveText('One plan.');
  await byName(page, 'Next day').click();
  await expect(notes(page)).toBeEmpty();
  await byName(page, 'Back').click();
  await expect(date(page, 22)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(date(page, 23)).toBeFocused();
  await date(page, 22).click();
  await expect(notes(page)).toHaveText('One plan.');
});

test('手機月曆選取日顯示到分，打開小數偏好後其他日也保留分位', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await byName(page, 'Calendar').click();
  const group = page.getByRole('group', { name: 'October 2026' });
  const days = group.getByRole('button', { name: /^Day \d+:/ });
  const selected = days.first();
  await selected.click();
  const amount = (label: string | null) => label!.match(/[+-]?\$[\d,]+\.\d{2}/)![0].replace(/[$,]/g, '');
  expect(await selected.innerText()).toContain(amount(await selected.getAttribute('aria-label')));
  await byName(page, 'Reports').click();
  await page.getByRole('switch', { name: 'Show cents' }).click();
  await byName(page, 'Calendar').click();
  await expect(days.first()).toBeVisible();
  for (const day of await days.all()) {
    const value = amount(await day.getAttribute('aria-label'));
    if (value.length <= 7) expect(await day.innerText()).toContain(value);
    expect(await day.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
});

test('手機月曆有交易的日格單點就能寫，跨月及查看當日後回到原稿', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 812 });
  await byName(page, 'Calendar').click();
  const day = page.getByRole('button', { name: /^Day \d+:/ }).first();
  await day.click();
  await expect(notes(page)).toBeFocused();
  await page.keyboard.type('Stay patient.');
  await expect(page).toHaveURL(/\/calendar/);
  await byName(page, 'Open day page').click();
  await expect(notes(page)).toHaveText('Stay patient.');
  await byName(page, 'Back').click();
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  await byName(page, 'Next month').click();
  await expect(notes(page)).toBeEmpty();
  const quick = page.locator('.app-fab');
  await expect(quick).toHaveAccessibleName('Add trade for Nov 1, 2026');
  await quick.click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Nov 1, 2026' })).toBeVisible();
  await page.keyboard.press('Escape');
  await byName(page, 'Previous month').click();
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  await day.click();
  await expect(notes(page)).toHaveText('Stay patient.');
});

test('點日直接在原頁寫覆盤，切月後回來取同日，新增交易帶入該日', async ({ page }) => {
  await expect(date(page, 22)).toHaveAttribute('aria-pressed', 'true');
  await byName(page, 'Next month').click();
  await date(page, 18).click();
  await expect(notes(page)).toBeFocused();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.type('Wait for a second signal.');
  await byName(page, 'Calm').click();
  await byName(page, 'Previous month').click();
  await expect(notes(page)).toBeEmpty();
  await byName(page, 'Next month').click();
  await expect(date(page, 18)).toHaveAttribute('aria-pressed', 'true');
  await expect(notes(page)).toHaveText('Wait for a second signal.');
  await expect(byName(page, 'Calm')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: /Add trade for Nov 18, 2026/ }).click();
  const form = page.getByRole('dialog');
  await expect(form).toBeVisible();
  await expect(form.getByRole('button', { name: /Nov 18, 2026|2026-11-18/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await byName(page, 'Open day page').click();
  await expect(page).toHaveURL(/\/day\/2026-11-18/);
  await expect(page.getByText('Wait for a second signal.')).toBeVisible();
  await page.goBack();
  await expect(notes(page)).toHaveText('Wait for a second signal.');
});

test('方向鍵逐日逐週切換，跨年與回到今天不錯月，Enter 直接寫字', async ({ page }) => {
  await date(page, 31).focus();
  await page.keyboard.press('ArrowRight');
  await expect(date(page, 1)).toBeFocused();
  await expect(date(page, 1)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(date(page, 8)).toBeFocused();
  await page.keyboard.press('Shift+PageUp');
  await expect(page.getByRole('group', { name: 'November 2025' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(notes(page)).toBeFocused();
  await byName(page, 'Today').click();
  await expect(date(page, 22)).toHaveAttribute('aria-current', 'date');
  await expect(date(page, 22)).toHaveAttribute('aria-pressed', 'true');
});

test('觸控窄畫面七欄不裁切，取消滑動不選日，滑動後不殘留點擊', async ({ page }) => {
  await byName(page, 'Show month grid').click();
  const days = page.getByRole('group', { name: 'October 2026' });
  for (const width of [320, 360, 390, 414, 640, 768, 901, 1024, 1366, 1920]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(days).toBeVisible();
    expect(await days.evaluate((el) => Array.from(el.querySelectorAll('button')).filter((b) =>
      b.scrollWidth > b.clientWidth + 1 || b.getBoundingClientRect().height < 40).length)).toBe(0);
    expect(await page.getByRole('main').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const drag = async (dx: number, dy: number, cancel = false) => {
    const day = date(page, 22);
    const event = { pointerType: 'touch', pointerId: 2, isPrimary: true, clientX: 230, clientY: 100 };
    await day.dispatchEvent('pointerdown', event);
    await day.dispatchEvent('pointermove', { ...event, clientX: 230 + dx, clientY: 100 + dy });
    await day.dispatchEvent(cancel ? 'pointercancel' : 'pointerup', { ...event, clientX: 230 + dx, clientY: 100 + dy });
  };
  await drag(-170, 4, true);
  await drag(-120, 190);
  await drag(-55, 2);
  await expect(days).toBeVisible();
  await expect(date(page, 22)).toHaveAttribute('aria-pressed', 'true');
  await drag(-150, 10);
  const next = page.getByRole('group', { name: 'November 2026' });
  await expect(next).toBeVisible();
  await date(page, 16).dispatchEvent('click', { detail: 1 });
  await expect(date(page, 16)).toHaveAttribute('aria-pressed', 'false');
  await date(page, 16).click();
  await expect(date(page, 16)).toHaveAttribute('aria-pressed', 'true');
});

test('月底與單日金額錢分一致，進出逐筆筆記後保留選日、主題與草稿', async ({ page }) => {
  await page.getByRole('button', { name: /^Day \d+:/ }).first().click();
  const selected = page.locator('[aria-pressed="true"][data-date]');
  const iso = await selected.getAttribute('data-date');
  await notes(page).fill('Short note.');
  const day = page.getByRole('region', { name: /Oct \d+, 2026/ });
  const rows = day.getByRole('listitem');
  await expect(rows.first()).toBeVisible();
  const cents = (s: string) => Math.round(Number(s.replace(/[$,]/g, '')) * 100);
  const amounts = await rows.locator('data').allTextContents();
  const daily = await day.locator('data').first().textContent();
  expect(amounts.reduce((sum, value) => sum + cents(value), 0)).toBe(cents(daily!));
  await rows.first().getByRole('button').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'Toggle theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await byName(page, 'Reports').click();
  await byName(page, 'Dashboard').click();
  await expect(selected).toHaveAttribute('data-date', iso!);
  await expect(notes(page)).toHaveText('Short note.');
});
