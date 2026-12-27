// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '@/i18n';
import { useAuthStore } from '@/store/authStore';
import { useUiStore } from '@/store/uiStore';
import { apiFetch, AUTH_TOKEN_KEY } from '@/lib/apiClient';
import { App } from './App';

vi.mock('@/lib/apiConfig', () => ({ PORTFOLIO: true, API_BASE_URL: 'http://api.test' }));

const user = { name: 'Keel Demo', email: 'demo@keel.example' };
const settings = { platforms: [{ id: 'p', name: 'Demo', accounts: [{ id: 'a', name: 'Trial' }] }], tags: [] };
const requests: string[] = [];

function session(demo: string) {
  const claims = { sub: '1', exp: Math.floor(Date.now() / 1000) + 3600, demo };
  return { token: 'e30.' + btoa(JSON.stringify(claims)) + '.test', user };
}

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><App oauthRequest={{ client_id: 'test' }} /></QueryClientProvider>);
}

beforeEach(() => {
  requests.length = 0;
  useUiStore.setState({ tab: 'settings', lang: 'en', tradeModalOpen: false });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    requests.push((init?.method ?? 'GET') + ' ' + path);
    if (path === '/api/auth/login') return Response.json(session('true'));
    if (path === '/api/settings') return Response.json(settings);
    if (path === '/api/trades/average-loss') return Response.json({ averageLoss: null, losingTradeCount: 0 });
    if (path.startsWith('/api/journal/daily/')) return new Response(null, { status: 404 });
    return Response.json([]);
  }));
});

afterEach(async () => {
  cleanup();
  useAuthStore.getState().logout();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  await i18n.changeLanguage('en');
  vi.unstubAllGlobals();
});

it('公開登入只使用示範帳密，忽略重設密碼與授權，繁中與英文皆可操作', async () => {
  window.history.replaceState(null, '', '/?resetToken=test');
  mount();
  expect(screen.getByText(user.email)).toBeTruthy();
  expect(screen.getByText('KeelDemo2026!')).toBeTruthy();
  expect(document.querySelector('input')).toBeNull();
  expect(screen.getAllByRole('button')).toHaveLength(3);
  fireEvent.click(screen.getByRole('button', { name: '繁體中文' }));
  fireEvent.click(screen.getByRole('button', { name: '進入示範版' }));
  await screen.findByRole('navigation');
  await act(() => vi.dynamicImportSettled());
  expect(await screen.findByText('顯示偏好')).toBeTruthy();
  expect(fetch).toHaveBeenCalledWith('http://api.test/api/auth/login', expect.objectContaining({
    body: JSON.stringify({ email: user.email, password: 'KeelDemo2026!' }),
  }));
  expect(sessionStorage.getItem(AUTH_TOKEN_KEY)).toBeTruthy();
  expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBeNull();
  expect(requests).toEqual(['POST /api/auth/login', 'GET /api/settings']);
});

it('誤接到一般使用者權杖不登入，未登入或沒有 demo claim 也不送出寫入', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(session('false')));
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Open demo' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/unavailable/);
  expect(useAuthStore.getState().isAuthenticated).toBe(false);
  expect(await useAuthStore.getState().register(user.name, user.email, 'test')).toBe('error');
  expect(await useAuthStore.getState().updateProfile(user.name, user.email)).toBe('forbidden');
  await expect(apiFetch('/api/auth/register', { method: 'POST' })).rejects.toMatchObject({ status: 403 });
  await expect(apiFetch('/api/trades', { method: 'POST' })).rejects.toMatchObject({ status: 403 });
  expect(fetch).toHaveBeenCalledTimes(1);
});

async function openWorkspace() {
  useAuthStore.setState({ isAuthenticated: true, user });
  mount();
  return within(await screen.findByRole('navigation'));
}

function expectReadOnlyRequests() {
  expect(requests.some(path => /transactions|missing-journal|users|export|oauth|api-tokens/.test(path))).toBe(false);
  expect(requests.every(path => path.startsWith('GET '))).toBe(true);
}

it('六頁導覽不含資金帳本，設定保留本機偏好，交易試算不開放上傳、儲存與刪除', async () => {
  const nav = await openWorkspace();
  expect(nav.getAllByRole('button')).toHaveLength(6);
  expect(nav.queryByRole('button', { name: 'Funding' })).toBeNull();
  await act(() => vi.dynamicImportSettled());
  const main = within(screen.getByRole('main'));
  fireEvent.click(await main.findByRole('switch', { name: 'Show cents' }));
  expect(useUiStore.getState().showCents).toBe(true);
  expect(main.queryByRole('button', { name: /profile|account|export|AI connection/i })).toBeNull();
  fireEvent.click(nav.getByRole('button', { name: 'Trade Log' }));
  await act(() => vi.dynamicImportSettled());
  fireEvent.click(await main.findByRole('button', { name: 'Trade simulator' }));
  await act(() => vi.dynamicImportSettled());
  const dialog = within(await screen.findByRole('dialog', { name: 'Trade simulator' }));
  expect(dialog.queryByRole('button', { name: /Save|Delete/ })).toBeNull();
  expect(document.querySelector('input[type=file]')).toBeNull();
  fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
  expectReadOnlyRequests();
}, 15000);

it('筆記不開放上傳或貼圖，總覽無淨現金流選項與交易流水請求', async () => {
  const nav = await openWorkspace();
  fireEvent.click(nav.getByRole('button', { name: 'Journal' }));
  await act(() => vi.dynamicImportSettled());
  const editor = await screen.findByRole('textbox', { name: 'Daily notes' });
  expect(document.querySelector('input[type=file]')).toBeNull();
  fireEvent.paste(editor, { clipboardData: { files: [new File(['test'], 'test.png', { type: 'image/png' })] } });
  expect(await screen.findByText('Images are unavailable in this demo.')).toBeTruthy();
  fireEvent.click(nav.getByRole('button', { name: 'Dashboard' }));
  await act(() => vi.dynamicImportSettled());
  fireEvent.click(await screen.findByRole('button', { name: 'Customize' }));
  expect(screen.queryByText('Net Cashflow')).toBeNull();
  expect(requests).toContain('GET /api/trades');
  expectReadOnlyRequests();
}, 15000);
