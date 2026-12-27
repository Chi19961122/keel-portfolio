// Exercise the real public bundle, login, API and data. Does not intercept or mock HTTP.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const port = Number(process.env.KEEL_PORT || 3000);
assert(Number.isInteger(port) && port >= 1024 && port < 65536);
const base = 'http://127.0.0.1:' + port;
const destination = process.env.KEEL_CAPTURE;
if (destination) await mkdir(destination, { recursive: true });
const issues = [];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });

async function check(locale, width, height) {
  const zh = locale.startsWith('zh');
  const page = await browser.newPage({
    viewport: { width, height }, locale, timezoneId: 'Asia/Taipei',
    colorScheme: zh ? 'light' : 'dark', reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(30000);
  page.on('pageerror', e => issues.push(e.message));
  page.on('console', msg => {
    if (msg.type() === 'error' && /content security policy/i.test(msg.text())) issues.push('CSP error');
  });
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.protocol.startsWith('http') && url.origin !== base) issues.push('Unexpected origin ' + url.origin);
    if (request.method() !== 'GET' && !['/api/auth/login', '/api/auth/refresh'].includes(url.pathname)) {
      issues.push(request.method() + ' ' + url.pathname);
    }
  });
  page.on('response', res => {
    const key = new URL(res.url()).pathname;
    if (res.status() >= 400 && !(res.status() === 404 && key.startsWith('/api/journal/'))) {
      issues.push(res.status() + ' ' + key);
    }
  });

  async function capture(name) {
    await page.mouse.move(1, 1);
    await page.evaluate(() => document.fonts.ready);
    const layout = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      uploads: document.querySelectorAll('input[type=file]').length,
    }));
    assert(layout.overflow < 2 && !layout.uploads, name + ' unexpected horizontal overflow or upload form');
    const visible = await page.locator('body').innerText();
    assert.doesNotMatch(visible, /\b(?:MNQ|MES|MGC|MCL|NQ)\b|進出場|做空|做多|勝率|口數|Win rate|Trade simulator/i, name);
    if (destination) {
      await page.screenshot({
        path: path.join(destination, (zh ? '' : 'phone-') + name + '.png'), animations: 'disabled',
      });
    }
  }

  await page.goto(base + '/');
  const button = name => page.getByRole('button', { name, exact: true });
  await page.getByText('demo@keel.example', { exact: true }).waitFor();
  const open = button(zh ? '進入示範版' : 'Open demo');
  await open.waitFor();
  async function verifyLinks() {
    const repo = 'https://github.com/Chi19961122/keel-portfolio';
    const link = page.getByRole('link', { name: zh ? '開發歷程' : 'Development history', exact: true });
    assert.equal(await link.getAttribute('href'), repo + '/blob/main/docs/' + (zh ? 'history.md' : 'english.md#development-history'));
    assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
    assert.equal(await page.getByRole('link', { name: 'GitHub', exact: true }).getAttribute('href'), repo);
  }
  await verifyLinks();
  assert(await page.locator('h1').evaluate(h => h.clientHeight < parseFloat(getComputedStyle(h).fontSize) * 1.5),
    'Portfolio title should fit on a single line');
  await capture('login');
  const initialTrades = page.waitForResponse(res => res.url().startsWith(base + '/api/trades?') && res.ok());
  await open.click();
  const loaded = await initialTrades;
  const trades = await loaded.json();
  assert.equal(trades.length, 160);
  assert.equal(new Set(trades.map(t => t.sym)).size, 6);
  const nav = page.locator('header nav');
  await nav.waitFor();
  assert.equal(await nav.getByRole('button').count(), 6);
  await page.getByText(zh ? '示範 · 不儲存' : 'Read-only demo', { exact: true }).waitFor();
  await page.getByRole('slider').first().waitFor({ state: 'attached' });
  await capture('dashboard');
  await button(zh ? '怎麼看這份投資日誌' : 'How to read this journal').click();
  const guide = page.getByRole('dialog');
  await guide.getByRole('button', { name: zh ? '持有部位' : 'Holdings', exact: true }).click();
  await guide.getByText(/NT\$62\.51/).waitFor();
  await guide.getByText(/9\.58%/).waitFor();
  await capture('guide');
  await page.keyboard.press('Escape');
  await guide.waitFor({ state: 'hidden' });

  const tabs = zh ? ['買進紀錄', '日曆', '筆記', '資產配置', '設定'] : ['Purchases', 'Calendar', 'Journal', 'Allocation', 'Settings'];
  for (const [i, route] of ['trades', 'calendar', 'journal', 'reports', 'settings'].entries()) {
    const item = nav.getByRole('button', { name: tabs[i], exact: true });
    await item.click();
    await page.waitForURL(url => url.pathname === '/' + route);
    await page.locator('main').waitFor();
    await page.waitForLoadState('networkidle');
    await page.waitForFunction(() => document.querySelector('main')?.innerText.trim().length > 12);
    if (route === 'settings') await page.getByText(zh ? '顯示偏好' : 'Display preferences').first().waitFor();
    if (route === 'journal') await page.getByRole('searchbox', { name: zh ? '搜尋投資筆記' : 'Search journal' }).waitFor();
    await capture(route);
    if (route === 'reports') {
      const funds = page.getByRole('group', { name: zh ? '依 ETF 篩選' : 'Filter by ETF' });
      assert.equal(await funds.getByRole('button').count(), 6);
      await page.getByText('NT$219,465', { exact: true }).waitFor();
      const first = funds.getByRole('button', { name: /0050/ });
      await first.click();
      assert.equal(await first.getAttribute('aria-pressed'), 'true');
      await button(zh ? '6 個月' : '6M').click();
      const bars = page.getByRole('group', { name: zh ? '選擇投入月份' : 'Select contribution month' }).getByRole('button');
      assert.equal(await bars.count(), 6);
      await bars.first().click();
      assert.equal(await bars.first().getAttribute('aria-pressed'), 'true');
      await capture('allocation-filter');
      await button(zh ? '全部 ETF' : 'All ETFs').click();
      if (zh) {
        const theme = button('深色模式');
        await theme.click();
        await page.locator('html[data-theme="dark"]').waitFor();
        await capture('reports-dark');
        await theme.click();
        await button('2 個組合已選取').click();
        await button('股息組合').click();
        await funds.getByRole('button').nth(3).waitFor({ state: 'detached' });
        await funds.getByRole('button').nth(2).waitFor();
        assert.equal(await funds.getByRole('button').count(), 3);
        await capture('funds');
        await button('全選 2 個組合').click();
        await funds.getByRole('button').nth(5).waitFor();
        await page.keyboard.press('Escape');
      }
    }
    if (route === 'settings') await verifyLinks();
    if (route === 'journal' && zh) {
      const keyword = page.getByRole('searchbox', { name: '搜尋投資筆記' });
      await keyword.fill('定期定額');
      const result = page.locator('main p').filter({ hasText: '本週完成定期定額' }).first();
      await result.locator('mark', { hasText: '定期定額' }).waitFor();
      await keyword.fill('');
    }
    if (route === 'trades') {
      await button(zh ? '投入試算' : 'Investment calculator').first().click();
      await page.getByRole('dialog').waitFor();
      const simulation = page.getByRole('dialog');
      await simulation.getByText('NT$9,933.50', { exact: true }).waitFor();
      await simulation.getByText('NT$66.50', { exact: true }).waitFor();
      await capture('simulator');
      await simulation.getByRole('textbox', { name: zh ? '投入預算' : 'Budget' }).fill('686');
      await simulation.getByText('10', { exact: true }).waitFor();
      await simulation.getByText('NT$0.00', { exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await simulation.waitFor({ state: 'hidden' });
      await button(zh ? '查看買進明細' : 'View purchase details').first().click();
      const details = page.getByRole('dialog', { name: zh ? '買進明細' : 'Purchase details' });
      await details.getByText(zh ? '投入成本（含手續費）' : 'Cost including fee').waitFor();
      await capture('purchase');
      await details.getByRole('button', { name: zh ? '開啟筆記' : 'Open notes' }).click();
      await page.getByRole('textbox', { name: zh ? '買進筆記' : 'Purchase notes' }).waitFor();
      await page.getByText(zh ? '範例筆記' : 'Sample note', { exact: true }).first().waitFor();
      await capture('purchase-notes');
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
    }
  }
  await page.reload();
  await nav.waitFor();
  await page.getByText(zh ? '顯示偏好' : 'Display preferences').first().waitFor();
  console.log(locale, width, 'login, guide, 6 tabs, purchases, notes, calculator, allocation and refresh passed');
  await page.close();
}

try {
  await check('zh-TW', 1440, 960);
  await check('en-US', 390, 844);
  assert.deepEqual(issues, []);
} finally {
  if (issues.length) console.error(issues);
  await browser.close();
}
