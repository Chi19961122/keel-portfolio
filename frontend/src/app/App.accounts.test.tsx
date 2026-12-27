// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/i18n';
import { useAuthStore } from '@/store/authStore';
import { AUTH_TOKEN_KEY, bindApiSession } from '@/lib/apiClient';
import { readBrowserSession } from '@/lib/browserSession';
import { useToastStore } from '@/store/toastStore';
import { useUiStore } from '@/store/uiStore';
import { todayISO } from '@/lib/today';
import { App } from './App';

vi.mock('@/lib/apiConfig', () => ({ PORTFOLIO: false, API_BASE_URL: 'http://api.test' }));

const settings = {
  platforms: [
    { id: 'empty', name: 'Empty', accounts: [] },
    { id: 'pf', name: 'Review', accounts: [{ id: 'real-account', name: 'Buyer' }, { id: 'second', name: 'Hedge' }] },
  ],
  tags: ['review'],
};

function renderTrades() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><App /></QueryClientProvider>);
}

// 先等設定完成、工作區掛載，才會開始載入目前分頁。冷啟動不依賴一秒內完成 Vite 轉譯。
async function openInitialPage() {
  renderTrades();
  await screen.findByRole('main');
  await act(() => vi.dynamicImportSettled());
}

describe('API 模式從交易頁直接開啟', () => {
  const requests: string[] = [];
  let fail = false;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    useToastStore.setState({ messages: [] });
    requests.length = 0;
    fail = false;
    useAuthStore.setState({ isAuthenticated: true, user: { name: 'Tester', email: 'test@example.invalid' } });
    useUiStore.setState({ tab: 'tradelog', activeAccountIds: ['ac-apex-50k'], tradeModalOpen: false });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const { pathname: path, search } = new URL(url);
      requests.push(path + search);
      if (path === '/api/settings') return Response.json(settings, { status: fail ? 500 : 200 });
      if (path === '/api/trades/average-loss') return Response.json({ averageLoss: null, losingTradeCount: 0 });
      return Response.json([]);
    }));
  });

  afterEach(() => {
    cleanup();
    bindApiSession(null);
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('載入登入者的設定後再查交易，不會用預設示範帳戶送出請求', async () => {
    await openInitialPage();
    await waitFor(() => expect(requests).toContain('/api/trades?accountIds=real-account'), { timeout: 5000 });
    expect(requests[0]).toBe('/api/settings');
    expect(requests.some((url) => url.includes('ac-apex'))).toBe(false);
    expect(screen.getByRole('button', { name: 'Review · Buyer' }).textContent).toBe('Buyer');
    fireEvent.click(await screen.findByRole('button', { name: /\+ Add Trade/i }));
    const form = await screen.findByRole('dialog', { name: 'Add Trade' }, { timeout: 5000 });
    expect(within(form).getByRole('combobox', { name: 'Account' }).textContent).toContain('Review · Buyer');
  });

  it('直接開啟帳本只查今天待寫，首次開交易表單才查歷史、商品與均虧', async () => {
    useUiStore.setState({ tab: 'funding', tradeModalOpen: false });
    await openInitialPage();
    await screen.findByText('No funding transactions yet.');
    expect(requests).toContain(`/api/trades/missing-journal/${todayISO()}?accountIds=real-account`);
    expect(requests).not.toContain('/api/trades?accountIds=real-account');
    expect(requests).not.toContain('/api/journal/trades');
    expect(requests).not.toContain('/api/instruments');
    expect(requests).not.toContain('/api/trades/average-loss');
    act(() => useUiStore.getState().openTradeModal(null));
    await act(() => vi.dynamicImportSettled());
    await screen.findByRole('dialog', { name: 'Add Trade' });
    await waitFor(() => expect(requests).toContain('/api/instruments'));
    expect(requests).toContain('/api/trades?accountIds=real-account');
    expect(requests).toContain('/api/trades/average-loss');
    act(() => useUiStore.getState().closeTradeModal());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('設定頁重新選帳戶只查該組提醒，不下載整份交易或逐筆筆記', async () => {
    useUiStore.setState({ tab: 'settings' });
    renderTrades();
    await screen.findByRole('button', { name: 'Review · Buyer' });
    act(() => useUiStore.getState().setActiveAccountIds(['second', 'real-account']));
    await waitFor(() => expect(requests).toContain(
      `/api/trades/missing-journal/${todayISO()}?accountIds=real-account&accountIds=second`,
    ));
    expect(requests.some((url) => url.startsWith('/api/trades?'))).toBe(false);
    expect(requests).not.toContain('/api/journal/trades');
  });

  it('筆記清單與當日全文並行，清單到齊後沿用同一份編輯器', async () => {
    useUiStore.setState({ tab: 'journal', journalWritingDate: null });
    let release!: (value: Response) => void;
    const pending = new Promise<Response>(resolve => { release = resolve; });
    const fetchPage = globalThis.fetch;
    const path = '/api/journal/daily/' + todayISO();
    let reads = 0;
    vi.stubGlobal('fetch', (input: string) => {
      const route = new URL(input).pathname;
      if (route === '/api/journal/trades') return pending;
      if (route === path) {
        reads++;
        return Promise.resolve(Response.json({ entryDate: todayISO(), notes: 'Today', mood: null }));
      }
      return fetchPage(input);
    });
    await openInitialPage();
    await waitFor(() => expect(reads).toBe(1));
    expect(screen.queryByRole('textbox', { name: 'Daily notes' })).toBeNull();
    await act(async () => release(Response.json([])));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Daily notes' }).textContent).toBe('Today'));
    expect(reads).toBe(1);
  });

  function signInAs(id: string, remember = true) {
    const storage = remember ? localStorage : sessionStorage;
    storage.setItem(AUTH_TOKEN_KEY, `e30.${btoa(JSON.stringify({ sub: id }))}.test`);
    bindApiSession(readBrowserSession(true));
  }

  it('重新載入在第一次查詢前恢復多帳戶。相同帳戶代碼也不沿用上一位使用者的選取', async () => {
    signInAs('17');
    renderTrades();
    await screen.findByRole('button', { name: 'Review · Buyer' });
    act(() => useUiStore.getState().toggleAccount('second'));
    cleanup();
    requests.length = 0;
    useUiStore.setState({ activeAccountIds: ['ac-apex-50k'] });
    renderTrades();
    expect((await screen.findByRole('button', { name: '2 accounts selected' })).textContent).toBe('2');
    await waitFor(() => expect(requests.find((url) => url.startsWith('/api/trades?'))).toContain('accountIds=second'));
    cleanup();
    signInAs('18');
    renderTrades();
    await screen.findByRole('button', { name: 'Review · Buyer' });
    expect(useUiStore.getState().activeAccountIds).toEqual(['real-account']);
  });

  it('未記住登入時只寫入分頁，失效帳戶會剔除並提示，完整失效時回到可用帳戶', async () => {
    signInAs('19', false);
    renderTrades();
    await screen.findByRole('button', { name: 'Review · Buyer' });
    act(() => useUiStore.getState().setActiveAccountIds(['second']));
    cleanup();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(2);
    const [old] = settings.platforms[1].accounts.splice(1);
    try {
      renderTrades();
      await screen.findByRole('button', { name: 'Review · Buyer' });
      expect(useToastStore.getState().messages.at(-1)?.text).toMatch(/no longer available/i);
    } finally {
      settings.platforms[1].accounts.push(old);
    }
  });

  it('瀏覽器拒絕儲存偏好仍可選取', async () => {
    signInAs('20');
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    try {
      renderTrades();
      await screen.findByRole('button', { name: 'Review · Buyer' });
      act(() => useUiStore.getState().toggleAccount('second'));
      expect(useUiStore.getState().activeAccountIds).toHaveLength(2);
    } finally {
      write.mockRestore();
    }
  });

  it('載入失敗不顯示假帳戶及新增入口，重試成功才能操作', async () => {
    fail = true;
    renderTrades();
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.queryByRole('button', { name: /\+ Add Trade/i })).toBeNull();
    expect(requests).toEqual(['/api/settings']);
    fail = false;
    fireEvent.click(retry);
    await screen.findByRole('button', { name: 'Review · Buyer' });
    expect(requests.filter((url) => url === '/api/settings')).toHaveLength(2);
  });
});
