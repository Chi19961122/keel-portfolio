// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, renderHook, waitFor } from '@testing-library/react';
import { makeTrade } from '@/test/factories';
import { journalKeys } from './queryKeys';
import { setTodayForTesting } from '@/lib/today';

/**
 * 逐筆交易筆記的 API 模式：端點路徑、404 語意、請求形狀。
 * 沿用 useTradeMutations.api.test.tsx 的替身模式（換掉 apiConfig／apiClient）。
 *
 * 關鍵語意：後端對「交易不存在／別人的／自己但還沒寫過」的 GET 一律回逐字相同的 404，
 * 前端必須把 404 當成「還沒寫過筆記」（null → 空白筆記），不是錯誤。
 */

vi.mock('@/lib/apiConfig', () => ({ PORTFOLIO: false, API_BASE_URL: 'http://api.test' }));

const apiFetchMock = vi.fn();
vi.mock('@/lib/apiClient', () => ({ apiFetch: (...args: unknown[]) => apiFetchMock(...args) }));

const { useJournal } = await import('./useJournal');
const { useJournalMutation } = await import('./useJournalMutation');
const { useAllJournals } = await import('./useAllJournals');
const { useDailySummaries } = await import('./useDailySummaries');
const { useDailySummary } = await import('./useDailySummary');
const { useJournalText } = await import('./useJournalText');
const { useJournalReminder } = await import('./useJournalReminder');

function jsonResponse(status: number, body: unknown): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

function makeWrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, wrapper };
}

beforeEach(() => {
  apiFetchMock.mockReset();
});

afterEach(() => {
  cleanup();
  setTodayForTesting(null);
});

it('切頁共用兩份清單，編輯器重讀全文，寫入失效與逾期摘要立即重查', async () => {
  const { wrapper, queryClient } = makeWrapper();
  apiFetchMock.mockImplementation(async (path: string) =>
    path.endsWith('42') || path.endsWith('2026-10-10') ? jsonResponse(404, null) : jsonResponse(200, []));
  function usePage() {
    return [useAllJournals(), useDailySummaries(), useDailySummary('2026-10-10', true), useJournal('42', true)];
  }
  async function visit() {
    const hook = renderHook(usePage, { wrapper });
    await waitFor(() => expect(hook.result.current.every(q => q.isSuccess && !q.isFetching)).toBe(true));
    hook.unmount();
  }
  await visit();
  expect(apiFetchMock).toHaveBeenCalledTimes(4);
  apiFetchMock.mockClear();
  await visit();
  expect(apiFetchMock.mock.calls.map(call => call[0])).toEqual(['/api/journal/daily/2026-10-10', '/api/journal/trades/42']);
  await queryClient.invalidateQueries({ queryKey: journalKeys.root });
  apiFetchMock.mockClear();
  await visit();
  expect(apiFetchMock).toHaveBeenCalledTimes(4);
  queryClient.setQueryData(journalKeys.all(), [], { updatedAt: Date.now() - 31_000 });
  apiFetchMock.mockClear();
  await visit();
  expect(apiFetchMock).toHaveBeenCalledWith('/api/journal/trades');
  expect(apiFetchMock).not.toHaveBeenCalledWith('/api/journal/daily');
});

describe('useJournal — GET /api/journal/trades/{tradeId}', () => {
  it('200：回傳 notes／emotions／mistakes（不帶 tradeId 欄位）', async () => {
    apiFetchMock.mockResolvedValue(jsonResponse(200, {
      tradeId: '42', notes: '<p>hi</p>', emotions: ['Calm'], mistakes: [{ label: 'x', checked: true }],
    }));
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useJournal('42', true), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(apiFetchMock.mock.calls[0][0]).toBe('/api/journal/trades/42');
    expect(result.current.data).toEqual({ notes: '<p>hi</p>', emotions: ['Calm'], mistakes: [{ label: 'x', checked: true }] });
  });

  it('404（還沒寫過／不是你的）：不是錯誤，data 為 null（編輯器以空白筆記起手）', async () => {
    apiFetchMock.mockResolvedValue(jsonResponse(404, {}));
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useJournal('42', true), { wrapper });
    await waitFor(() => expect(result.current.isFetched).toBe(true));

    expect(result.current.isError).toBe(false);
    expect(result.current.data).toBeNull();
  });

  it('500：才是錯誤', async () => {
    apiFetchMock.mockResolvedValue(jsonResponse(500, {}));
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useJournal('42', true), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
  });

  it('enabled=false 不發請求', () => {
    const { wrapper } = makeWrapper();
    renderHook(() => useJournal('42', false), { wrapper });
    expect(apiFetchMock).not.toHaveBeenCalled();
  });
});

describe('useJournalMutation — PUT /api/journal/trades/{tradeId}', () => {
  const entry = { notes: '<p>n</p>', emotions: ['FOMO'], mistakes: [{ label: 'y', checked: false }] };

  it('打新路徑、body 只含 notes／emotions／mistakes（不帶帳戶／商品／日期）', async () => {
    apiFetchMock.mockResolvedValue(jsonResponse(204, undefined));
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useJournalMutation(), { wrapper });
    result.current.mutate({ tradeId: '42', entry });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(apiFetchMock.mock.calls[0][0]).toBe('/api/journal/trades/42');
    expect(apiFetchMock.mock.calls[0][1].method).toBe('PUT');
    expect(JSON.parse(apiFetchMock.mock.calls[0][1].body)).toEqual(entry);
  });

  it('成功後把 entry 寫進該 tradeId 的 query cache', async () => {
    apiFetchMock.mockResolvedValue(jsonResponse(204, undefined));
    const { wrapper, queryClient } = makeWrapper();
    const { result } = renderHook(() => useJournalMutation(), { wrapper });
    result.current.mutate({ tradeId: '42', entry });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(queryClient.getQueryData(['journal', 'entry', '42'])).toEqual(entry);
  });

  it('404（交易不存在／不屬於你）：mutation 失敗，不寫 cache', async () => {
    apiFetchMock.mockResolvedValue(jsonResponse(404, {}));
    const { wrapper, queryClient } = makeWrapper();
    const { result } = renderHook(() => useJournalMutation(), { wrapper });
    result.current.mutate({ tradeId: '42', entry });
    await waitFor(() => expect(result.current.isError).toBe(true));

    expect(queryClient.getQueryData(['journal', 'entry', '42'])).toBeUndefined();
  });
});

describe('useAllJournals — GET /api/journal/trades', () => {
  it('打摘要清單新端點並原樣回傳（含 tradeId）', async () => {
    const rows = [{ tradeId: '1', accountId: 'a', symbol: 'MNQ', date: '2026-07-05', noteSnippet: 's', emotions: [], mistakes: [] }];
    apiFetchMock.mockResolvedValue(jsonResponse(200, rows));
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useAllJournals(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(apiFetchMock.mock.calls[0][0]).toBe('/api/journal/trades');
    expect(result.current.data).toEqual(rows);
  });
});

describe('useJournalReminder — 以交易為單位', () => {
  it('依本地日期及帳戶查詢同商品的兩筆待寫交易，不下載全部摘要', async () => {
    setTodayForTesting(new Date(2026, 9, 24));
    const trades = [
      makeTrade({ id: '1', sym: 'MNQ', date: '2026-10-24' }),
      makeTrade({ id: '2', sym: 'MNQ', date: '2026-10-24' }),
      makeTrade({ id: '3', sym: 'MES', date: '2026-10-24' }),
      makeTrade({ id: '4', sym: 'MNQ', date: '2026-10-23' }), // 非今天
    ];
    apiFetchMock.mockResolvedValue(jsonResponse(200, [trades[1], trades[0]]));
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useJournalReminder(['x/y', 'a1'], trades), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(apiFetchMock).toHaveBeenCalledTimes(1);
    expect(apiFetchMock.mock.calls[0][0]).toBe('/api/trades/missing-journal/2026-10-24?accountIds=a1&accountIds=x%2Fy');
    expect(result.current.data?.missingCount).toBe(2);
    expect(result.current.data?.missingTrades.map((t) => t.id)).toEqual(['2', '1']);
  });

  it('跨午夜回到分頁，用本地新日期更新提醒，停用時也不顯示舊快取', async () => {
    setTodayForTesting(new Date(2026, 11, 31, 23, 59));
    const trade = makeTrade({ date: '2027-01-01' });
    const { wrapper } = makeWrapper();
    apiFetchMock.mockResolvedValueOnce(jsonResponse(200, [])).mockResolvedValueOnce(jsonResponse(200, [trade]));
    const { result, rerender } = renderHook((empty: boolean) => useJournalReminder(['a1'], empty ? [] : undefined),
      { wrapper, initialProps: false });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data.missingCount).toBe(0);
    setTodayForTesting(new Date(2027, 0, 1, 0, 1));
    fireEvent.focus(window);
    await waitFor(() => expect(result.current.data.missingCount).toBe(1));
    expect(apiFetchMock.mock.calls.map(([path]) => path)).toEqual([
      '/api/trades/missing-journal/2026-12-31?accountIds=a1',
      '/api/trades/missing-journal/2027-01-01?accountIds=a1',
    ]);
    rerender(true);
    expect(result.current.data.missingCount).toBe(0);
  });

  it('今天沒有交易：不查詢', () => {
    setTodayForTesting(new Date(2026, 9, 24));
    const { wrapper } = makeWrapper();
    renderHook(() => useJournalReminder(['a1'], [makeTrade({ date: '2026-10-01' })]), { wrapper });
    renderHook(() => useJournalReminder([]), { wrapper });
    expect(apiFetchMock).not.toHaveBeenCalled();
  });
});

describe('搜尋長文', () => {
  it('按需讀取並依帳戶隔離，鍵不含關鍵字，更新筆記使全文失效', async () => {
    const { queryClient, wrapper } = makeWrapper();
    const { result, rerender } = renderHook(({ ids, active }) => useJournalText(ids, active, false), {
      wrapper, initialProps: { ids: ['a/b', '01'], active: false },
    });
    expect(apiFetchMock).not.toHaveBeenCalled();
    apiFetchMock.mockResolvedValueOnce(jsonResponse(200, { '1': '甲帳戶' }));
    rerender({ ids: ['a/b', '01'], active: true });
    await waitFor(() => expect(result.current.trade.data).toEqual({ '1': '甲帳戶' }));
    expect(apiFetchMock.mock.calls[0][0]).toBe('/api/journal/text/trades?accountIds=01&accountIds=a%2Fb');
    rerender({ ids: ['01', 'a/b'], active: true });
    expect(apiFetchMock).toHaveBeenCalledOnce();
    apiFetchMock.mockResolvedValueOnce(jsonResponse(200, { '2': '乙帳戶' }));
    rerender({ ids: ['b'], active: true });
    expect(result.current.trade.data).toBeUndefined();
    await waitFor(() => expect(result.current.trade.data).toEqual({ '2': '乙帳戶' }));
    apiFetchMock.mockResolvedValueOnce(jsonResponse(200, { '2': '已修改' }));
    await queryClient.invalidateQueries({ queryKey: journalKeys.root });
    await waitFor(() => expect(result.current.trade.data).toEqual({ '2': '已修改' }));
    expect(apiFetchMock).toHaveBeenCalledTimes(3);
  });

  it('只查每日，不要求交易帳戶，拒絕錯誤格式與失敗的回應', async () => {
    const { wrapper } = makeWrapper();
    apiFetchMock.mockResolvedValueOnce(jsonResponse(200, { '2026-12-12': null }));
    const { result } = renderHook(() => useJournalText([], true, true), { wrapper });
    await waitFor(() => expect(result.current.daily.isError).toBe(true));
    expect(apiFetchMock.mock.calls[0][0]).toBe('/api/journal/text/daily');
    expect(apiFetchMock).toHaveBeenCalledOnce();
    apiFetchMock.mockResolvedValueOnce(jsonResponse(503, {}));
    expect((await result.current.daily.refetch()).isError).toBe(true);
  });
});
