// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import i18n from '@/i18n';
import { useToastStore } from '@/store/toastStore';
import { journalKeys } from '@/features/journal/queryKeys';

/**
 * API 模式（有設定 `VITE_API_BASE_URL`）下 `update` / `remove` 的請求形狀與回應解析。
 *
 * 把 `apiConfig` 與 `apiClient` 換成替身，是因為要驗的正是這兩件事：
 * 送出去的 body 有沒有依「已變更才帶 accountId」的規則組出來，以及回應有沒有被正確解析。
 * 逐筆交易筆記之後 `PUT /api/trades/{id}` 不再回 409、回應也沒有 `journalMoved`：
 * 回應就是一筆 Trade；刪除仍回 `{ journalDeleted }`，文案照它走。
 */

vi.mock('@/lib/apiConfig', () => ({ PORTFOLIO: false, API_BASE_URL: 'http://api.test' }));

const apiFetchMock = vi.fn();
vi.mock('@/lib/apiClient', () => ({ apiFetch: (...args: unknown[]) => apiFetchMock(...args) }));

const { useTradeMutations } = await import('./useTradeMutations');

function jsonResponse(status: number, body: unknown): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

function renderMutations() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const result = renderHook(() => useTradeMutations(), { wrapper }).result;
  return { result, invalidateSpy };
}

const baseInput = { sym: 'MNQ', side: 'Long' as const, entry: 21500, exit: 21550, qty: 1, date: '2019-03-05', tags: [] };

describe('新增與匯入的重試識別碼', () => {
  beforeEach(() => { apiFetchMock.mockReset(); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('識別碼只放在請求頂層，重試保持不變，整批匯入只送一個', async () => {
    const { result, invalidateSpy } = renderMutations();
    const requestId = 'bcaa0d0d-65e3-409d-bf10-22ccb294b1e2';
    const vars = { requestId, accountId: 'acct-a', input: baseInput };
    apiFetchMock.mockRejectedValueOnce(new TypeError('connection reset'))
      .mockResolvedValueOnce(jsonResponse(201, { id: '42' }))
      .mockResolvedValueOnce(jsonResponse(200, { imported: 1 }));
    await expect(result.current.create.mutateAsync(vars)).rejects.toThrow('connection reset');
    expect(apiFetchMock).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['trades'] });
    await result.current.create.mutateAsync(vars);
    const batch = 'ca12308a-bdda-488e-93cc-083e235a9123';
    await result.current.importTrades.mutateAsync({ requestId: batch, accountId: 'acct-a', trades: [baseInput] });
    const bodies = apiFetchMock.mock.calls.map(([, opts]) => JSON.parse(opts.body));
    expect(bodies[0]).toEqual({ ...baseInput, accountId: 'acct-a', requestId });
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[2]).toEqual({ requestId: batch, accountId: 'acct-a', trades: [baseInput] });
  });
});

describe('useTradeMutations.update — API 模式', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('回應直接就是一筆 Trade', async () => {
    apiFetchMock.mockResolvedValue(jsonResponse(200, {
      id: '42',
      accountId: 'acct-b',
      sym: 'MES',
      side: 'Long',
      pnl: 120,
      entry: 21500,
      exit: 21550,
      qty: 1,
      date: '2019-03-05',
      tags: [],
    }));

    const { result } = renderMutations();
    result.current.update.mutate({ id: '42', input: baseInput, accountId: 'acct-b' });
    await waitFor(() => expect(result.current.update.isSuccess).toBe(true));

    expect(result.current.update.data?.id).toBe('42');
    expect(result.current.update.data?.sym).toBe('MES');
    expect(result.current.update.data?.accountId).toBe('acct-b');
  });

  it('accountId 有值才併入 PUT body；沒帶時 body 不得出現 accountId', async () => {
    apiFetchMock.mockResolvedValue(jsonResponse(200, { id: '42' }));
    const { result } = renderMutations();

    result.current.update.mutate({ id: '42', input: baseInput });
    await waitFor(() => expect(result.current.update.isSuccess).toBe(true));
    expect(apiFetchMock.mock.calls[0][0]).toBe('/api/trades/42');
    expect(JSON.parse(apiFetchMock.mock.calls[0][1].body)).not.toHaveProperty('accountId');

    apiFetchMock.mockClear();
    result.current.update.mutate({ id: '42', input: baseInput, accountId: 'acct-b' });
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(1));
    expect(JSON.parse(apiFetchMock.mock.calls[0][1].body).accountId).toBe('acct-b');
  });

  it('更改帳戶後刷新提醒及筆記清單的歸屬，不影響編輯中筆記', async () => {
    apiFetchMock.mockResolvedValue(jsonResponse(200, { id: '42' }));
    const { result, invalidateSpy } = renderMutations();
    result.current.update.mutate({ id: '42', input: baseInput, accountId: 'acct-b' });
    await waitFor(() => expect(result.current.update.isSuccess).toBe(true));

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['trades'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: journalKeys.reminders });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: journalKeys.all() });
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: journalKeys.root });
  });

  it('失敗（500）拋一般錯誤', async () => {
    apiFetchMock.mockResolvedValue(jsonResponse(500, {}));

    const { result } = renderMutations();
    result.current.update.mutate({ id: '42', input: baseInput });
    await waitFor(() => expect(result.current.update.isError).toBe(true));

    expect(result.current.update.error).toBeInstanceOf(Error);
  });
});

describe('useTradeMutations.remove — API 模式', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    useToastStore.setState({ messages: [] });
  });

  it('journalDeleted: true：失效 journal 命名空間並顯示「筆記已一併刪除」', async () => {
    apiFetchMock.mockResolvedValue(jsonResponse(200, { journalDeleted: true }));
    const { result, invalidateSpy } = renderMutations();
    result.current.remove.mutate('42');
    await waitFor(() => expect(result.current.remove.isSuccess).toBe(true));

    expect(apiFetchMock.mock.calls[0][0]).toBe('/api/trades/42');
    expect(apiFetchMock.mock.calls[0][1].method).toBe('DELETE');
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: journalKeys.root });
    expect(useToastStore.getState().messages.map((m) => m.text)).toEqual([i18n.t('toast.journalDeleted')]);
  });

  it('journalDeleted: false：刪除待寫交易也要刷新提醒，不顯示刪除筆記的提示', async () => {
    apiFetchMock.mockResolvedValue(jsonResponse(200, { journalDeleted: false }));
    const { result, invalidateSpy } = renderMutations();
    result.current.remove.mutate('42');
    await waitFor(() => expect(result.current.remove.isSuccess).toBe(true));

    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: journalKeys.root });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: journalKeys.reminders });
    expect(useToastStore.getState().messages).toEqual([]);
  });
});
