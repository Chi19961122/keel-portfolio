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
  await capture('login');
  const initialTrades = page.waitForResponse(res => res.url().startsWith(base + '/api/trades?') && res.ok());
  await open.click();
  const loaded = await initialTrades;
  const trades = await loaded.json();
  assert(trades.length >= 60 && trades.length <= 160);
  const nav = page.locator('header nav');
  await nav.waitFor();
  assert.equal(await nav.getByRole('button').count(), 6);
  await page.getByText(zh ? '示範 · 不儲存' : 'Read-only demo', { exact: true }).waitFor();
  await page.getByRole('slider').first().waitFor({ state: 'attached' });
  await capture('dashboard');

  const tabs = zh ? ['交易', '日曆', '筆記', '分析報表', '設定'] : ['Trade Log', 'Calendar', 'Journal', 'Reports', 'Settings'];
  for (const [i, route] of ['trades', 'calendar', 'journal', 'reports', 'settings'].entries()) {
    const item = nav.getByRole('button', { name: tabs[i], exact: true });
    await item.click();
    await page.waitForURL(url => url.pathname === '/' + route);
    await page.locator('main').waitFor();
    await page.waitForLoadState('networkidle');
    await page.waitForFunction(() => document.querySelector('main')?.innerText.trim().length > 12);
    if (route === 'settings') await page.getByText(zh ? '顯示偏好' : 'Display preferences').first().waitFor();
    if (route === 'journal') await page.getByRole('searchbox', { name: zh ? '搜尋日誌' : 'Search journal' }).waitFor();
    await capture(route);
    if (route === 'settings') await verifyLinks();
    if (route === 'journal' && zh) {
      const keyword = page.getByRole('searchbox', { name: '搜尋日誌' });
      await keyword.fill('回測');
      const result = page.locator('main p').filter({ hasText: '今天只練習等待回測' }).first();
      await result.locator('mark', { hasText: '回測' }).waitFor();
      await keyword.fill('');
    }
    if (route === 'trades') {
      await page.getByRole('main').getByRole('button', { name: zh ? '交易試算' : 'Trade simulator', exact: true }).first().click();
      await page.getByRole('dialog').waitFor();
      await capture('simulator');
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
    }
  }
  await page.reload();
  await nav.waitFor();
  await page.getByText(zh ? '顯示偏好' : 'Display preferences').first().waitFor();
  console.log(locale, width, 'login, 6 tabs, simulator, navigation and refresh passed');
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
