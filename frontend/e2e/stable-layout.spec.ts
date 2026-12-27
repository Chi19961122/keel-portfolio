import { expect, test, type Locator, type Page } from '@playwright/test';

const main = (page: Page) => page.getByRole('main');
const button = (page: Page, name: string | RegExp) => main(page).getByRole('button', { name, exact: typeof name === 'string' }).first();
const fit = async (page: Page) => expect(await main(page).evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);

// 以視窗為基準，涵蓋操作後尺寸和點擊座標。僅容許次像素進位。
async function track(...subjects: Locator[]) {
  const read = async () => Promise.all(subjects.map(async el => {
    const rect = await el.boundingBox();
    if (!rect) throw new Error('找不到操作位置 ' + el);
    return rect;
  }));
  const before = await read();
  return async () => {
    const after = await read();
    for (const [i, a] of after.entries()) {
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        expect(Math.abs(a[key] - before[i][key]), subjects[i] + ' ' + key + ' ' + before[i][key] + ' → ' + a[key]).toBeLessThanOrEqual(1);
      }
    }
  };
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date(2026, 9, 23, 12));
  await page.addInitScript(() => localStorage.setItem('chi_lang', 'zh-Hant'));
  await page.goto('/');
  await expect(page.locator('[data-sol-dial]')).toBeVisible();
  await page.locator('header button[aria-expanded]').first().click();
  await page.locator('header button[aria-disabled]').first().click();
  await page.keyboard.press('Escape');
  await page.evaluate(() => document.fonts.ready);
});

for (const [width, height] of [[1366, 820], [1080, 720], [390, 844], [320, 685]]) {
  test(`${width}px 換日、空月、遮蔽時日輪和操作保持原位`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const next = button(page, '後一天');
    const mask = button(page, /^(隱藏|顯示)總覽數字/);
    const summary = main(page).getByRole('group', { name: '績效期間' });
    const stable = await track(next, mask, button(page, '選擇月份'), page.locator('[data-sol-dial]'));
    const writer = await track(button(page, '當日檢討'), button(page, '冷靜'), button(page, /^補登 /), summary);
    await button(page, '前一天').click();
    await stable();
    await writer();
    await button(page, '下個月').click();
    await expect(page.locator('button[data-date="2026-11-01"]')).toHaveAttribute('aria-pressed', 'true');
    await stable();
    await writer();
    await mask.click();
    await expect(button(page, '當日檢討')).toBeHidden();
    await stable();
    await mask.click();
    await button(page, '上個月').click();
    await next.click();
    await stable();
    await writer();
    await fit(page);
    await button(page, '切換月曆方格').click();
    const calendar = await track(next, button(page, '當日檢討'), button(page, '選擇月份'));
    for (const month of ['09', '08']) {
      await button(page, '上個月').click();
      await expect(page.locator(`button[data-date="2026-${month}-01"]`)).toBeVisible();
      await calendar();
      await fit(page);
    }
  });
}

for (const width of [390, 320]) {
  test(`${width}px 完整月曆不因四到六週推移選日與覆盤`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.locator('header nav button').nth(2).click();
    await expect(button(page, '開啟當日頁')).toBeVisible();
    const stable = await track(button(page, '下個月'), button(page, '開啟當日頁'), button(page, '當日檢討'));
    for (const month of ['09', '08', '07', '06', '05', '04', '03', '02']) {
      await button(page, '上個月').click();
      await expect(main(page).locator(`button[data-return-focus="2026-${month}-01"]`)).toBeVisible();
      await stable();
      await fit(page);
    }
  });
}

const gotoPage = async (page: Page, index: number) => {
  await page.locator('header nav button').nth(index).click();
  await page.evaluate(() => document.fonts.ready);
};

for (const [width, height] of [[1366, 820], [1061, 800], [768, 1024], [390, 844], [320, 700]]) {
  test(`${width}px 交易篩選、排序、搜尋與清空不推動其他工具`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await gotoPage(page, 1);
    const trades = main(page);
    const result = button(page, '獲利交易');
    const search = trades.getByRole('searchbox');
    const symbol = trades.getByRole('combobox', { name: '精確商品代碼' });
    await expect(symbol).toBeVisible();
    const heading = await track(result, button(page, '虧損交易'), button(page, '貼上匯入'), symbol, search);
    await result.click();
    await heading();
    await button(page, '虧損交易').click();
    await heading();
    await button(page, '清除篩選').click();
    await heading();
    await search.fill('no-match-at-all');
    await heading();
    await fit(page);
    await search.press('Escape');
    if (width <= 640) await button(page, /篩選與排序/).click();
    const stable = await track(result, button(page, '本週'), button(page, '今日'), button(page, /^日期範圍/),
      button(page, '做多'), button(page, '所有策略'), symbol, search);
    await button(page, '本週').click();
    await stable();
    await button(page, '今日').click();
    await stable();
    await button(page, '做多').click();
    await stable();
    await fit(page);
    if (width > 1060) {
      const prices = await track(button(page, '損益'), button(page, '進場'));
      await button(page, '損益').click();
      await prices();
      await button(page, '進場').click();
      await prices();
    }
  });

  test(`${width}px 資金帳本切換流向時分組和搜尋位置不變`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await gotoPage(page, 5);
    const outgoing = button(page, '總投入');
    await expect(outgoing).toBeVisible();
    const targets = [outgoing, button(page, '總出金'), button(page, '依平台'), button(page, '依月份')];
    if (width > 900) targets.push(main(page).getByRole('searchbox'), main(page).getByRole('combobox', { name: '流水類別' }));
    const stable = await track(...targets);
    await outgoing.click();
    await stable();
    await button(page, '總出金').click();
    await stable();
    await button(page, '依月份').click();
    await stable();
    await button(page, '總出金').click();
    await stable();
    await fit(page);
  });
}

test('英語窄版切換有無費用和先後順序提示時，不移動近期交易', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/?range=2026-09');
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  const group = main(page).getByRole('group', { name: 'Performance period' });
  const month = group.getByRole('button', { name: 'Month', exact: true });
  const recent = main(page).getByRole('region', { name: 'Recent Trades' });
  await expect(recent).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await group.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const stable = await track(month, recent);
  await month.click();
  await expect(month).toHaveAttribute('aria-pressed', 'true');
  await stable();
  await group.getByRole('button', { name: 'Sep 2026' }).click();
  await stable();
});

for (const width of [1366, 820, 390, 320]) {
  test(`${width}px 指定月份與全部、本月、本季、本年可以在相同位置反覆比較`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await page.goto('/?range=2026-09');
    const group = main(page).getByRole('group', { name: '績效期間' });
    const month = group.getByRole('button', { name: '2026 年 9 月' });
    const keys = ['全部', '本月', '本季', '本年'].map(name => group.getByRole('button', { name, exact: true }));
    await expect(month).toHaveAttribute('aria-pressed', 'true');
    await page.evaluate(() => document.fonts.ready);
    await group.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const metrics = main(page).getByRole('group', { name: '總覽指標' });
    const recent = main(page).getByRole('region', { name: '最近交易' });
    const available = main(page).getByRole('group', { name: '有交易的月份' });
    await expect(available).toBeVisible();
    const stable = await track(group, ...keys, month, button(page, '自訂'), metrics, recent);
    const height = await main(page).evaluate(el => el.scrollHeight);
    for (const key of [...keys, month]) {
      await key.click();
      await expect(key).toHaveAttribute('aria-pressed', 'true');
      await stable();
      expect(Math.abs(await main(page).evaluate(el => el.scrollHeight) - height)).toBeLessThanOrEqual(1);
    }
    await expect(page).toHaveURL(/\/\?range=2026-09$/);
    await expect(available.getByRole('button', { name: '2026年9月', exact: true })).toBeDisabled();
    await available.getByRole('button', { name: '2026年10月', exact: true }).click();
    await expect(page).toHaveURL(/\/\?range=month$/);
    await expect(metrics).toBeFocused();
    await expect(available).toBeHidden();
    await fit(page);
  });
}

for (const width of [1366, 320]) {
  test(`${width}px 登入驗證新增及清除錯誤、切換密碼顯示都不移動欄位`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await page.getByRole('button', { name: '使用者選單 · KD' }).click();
    await page.getByRole('button', { name: '登出', exact: true }).click();
    const email = page.getByLabel('電子郵件', { exact: true });
    const password = page.getByLabel('密碼', { exact: true });
    await expect(email).toBeVisible();
    const login = button(page, '登入');
    await email.fill('bad email');
    await page.evaluate(() => document.fonts.ready);
    const stable = await track(email, password, page.getByRole('checkbox'), login);
    await login.click();
    await expect(main(page).getByRole('alert')).toHaveCount(2);
    await stable();
    await email.fill('example@example.invalid');
    await stable();
    await password.fill('mock entry');
    await expect(main(page).getByRole('alert')).toHaveCount(0);
    await button(page, '顯示密碼').click();
    await expect(password).toHaveAttribute('type', 'text');
    await stable();
    await fit(page);
  });
}

for (const width of [1366, 768, 320]) {
  test(`${width}px 當日頁切換空白日與交易日時，績效、心情和總結欄維持位置`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    // 選單一帳戶，24、26 日有資料，25 日沒有。
    await page.locator('header button[aria-expanded]').first().click();
    await page.getByRole('button', { name: '只看 Apex 資助交易 · Apex 5萬 #1', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.goto('/day/2026-10-24');
    const list = main(page).locator('[aria-labelledby=day-trades-h] ul');
    await expect(list).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const next = button(page, '後一天');
    const stable = await track(next, button(page, '冷靜'), button(page, '寫當日總結'), main(page).locator('[contenteditable=true]'));
    await next.click();
    await expect(main(page).getByText('這天沒有交易')).toBeVisible();
    await expect(list).toHaveCount(0);
    await stable();
    await next.click();
    await expect(list).toBeVisible();
    await stable();
    await fit(page);
  });
}

for (const [width, height] of [[1366, 820], [1024, 768], [390, 844], [320, 740]]) {
  test(`${width}px 週報連續換週、跳到最近交易與切精度時，七天和期間切換留在原位`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await gotoPage(page, 4);
    const prev = button(page, '上一週');
    const next = button(page, '下一週');
    const history = button(page, '全部期間');
    const days = main(page).getByRole('group', { name: '每日損益' });
    await expect(history).toBeVisible();
    const stable = await track(prev, next, history, days);
    await prev.click();
    await stable();
    await button(page, '最近有交易的一週').click();
    await stable();
    await main(page).getByRole('switch', { name: '顯示到分' }).click();
    await stable();
    for (let i = 0; i < 5; i++) await prev.click();
    await expect(main(page).getByText('該週無交易')).toBeVisible();
    await stable();
    await history.click();
    await stable();
    await fit(page);
  });
}

for (const width of [1366, 1120, 960]) {
  test(`${width}px 筆記切換範圍、無結果與取消搜尋不改變工具列寬高`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await gotoPage(page, 3);
    const search = main(page).getByRole('searchbox');
    const week = button(page, '本週');
    await expect(search).toBeVisible();
    const stable = await track(week, button(page, '今日'), button(page, /^日期範圍/), search);
    await week.click();
    await stable();
    await search.fill('no-match-at-all');
    await stable();
    await search.press('Escape');
    await button(page, '今日').click();
    await stable();
    await fit(page);
  });
}
