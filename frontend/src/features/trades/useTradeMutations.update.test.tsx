// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import '@/i18n';
import { useTradeMutations } from './useTradeMutations';
import { mockTradeStore } from '@/lib/mockTradeStore';
import { mockJournalStore } from '@/lib/mockJournalStore';
import { journalKeys } from '@/features/journal/queryKeys';
import { useToastStore } from '@/store/toastStore';
import i18n from '@/i18n';
import type { TradeFormInput } from '@/lib/tradeForm';

/**
 * 編輯交易的 mock 管道（未設定 `VITE_API_BASE_URL` 時的模式）。
 *
 * 逐筆交易筆記：筆記以 tradeId 為鍵，改帳戶／商品／日期後筆記自動跟著交易——
 * 沒有搬移、沒有衝突（不再有 409 / journalMoved），所以每一條都直接查 `mockJournalStore`
 * 確認筆記沒被動到、也沒有任何錯誤。
 *
 * 日期刻意用 2019-03：`seededTrades` 的假交易一律落在當月，避免測試隨執行月份飄移。
 * 每個 it 各自使用獨立的 accountId，避免共用模組層級 Map 造成跨測試汙染。
 */

const OLD_DATE = '2019-03-05';
const NEW_DATE = '2019-03-06';

function input(overrides: Partial<TradeFormInput> = {}): TradeFormInput {
  return { sym: 'MNQ', side: 'Long', entry: 21500, exit: 21550, qty: 1, date: OLD_DATE, tags: [], ...overrides };
}

function renderMutations() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useTradeMutations(), { wrapper });
  return { result, invalidateSpy };
}

describe('useTradeMutations.update — mock 模式（筆記跟著交易，無衝突）', () => {
  it('帶新 accountId：交易搬到新桶，筆記仍掛在同一個 tradeId，原樣不動', async () => {
    const src = 'acct-move-src';
    const dst = 'acct-move-dst';
    const trade = mockTradeStore.create(src, input());
    mockJournalStore.save(trade.id, { notes: '<p>搬移前寫的筆記</p>', emotions: ['Calm'], mistakes: [] });

    const { result } = renderMutations();
    result.current.update.mutate({ id: trade.id, input: input(), accountId: dst });
    await waitFor(() => expect(result.current.update.isSuccess).toBe(true));

    expect(result.current.update.data?.accountId).toBe(dst);
    expect(mockTradeStore.getByAccounts([dst]).some((t) => t.id === trade.id)).toBe(true);
    expect(mockTradeStore.getByAccounts([src]).some((t) => t.id === trade.id)).toBe(false);
    expect(mockJournalStore.get(trade.id)).toEqual({ notes: '<p>搬移前寫的筆記</p>', emotions: ['Calm'], mistakes: [] });
  });

  it('目標帳戶同日同商品已有別筆交易與其筆記：不再衝突，兩篇各自保留', async () => {
    const src = 'acct-noconflict-src';
    const dst = 'acct-noconflict-dst';
    const trade = mockTradeStore.create(src, input());
    const other = mockTradeStore.create(dst, input());
    mockJournalStore.save(trade.id, { notes: '<p>本筆</p>', emotions: [], mistakes: [] });
    mockJournalStore.save(other.id, { notes: '<p>目標帳戶那筆</p>', emotions: [], mistakes: [] });

    const { result } = renderMutations();
    result.current.update.mutate({ id: trade.id, input: input(), accountId: dst });
    await waitFor(() => expect(result.current.update.isSuccess).toBe(true));

    expect(mockTradeStore.getByAccounts([dst]).some((t) => t.id === trade.id)).toBe(true);
    expect(mockJournalStore.get(trade.id)?.notes).toBe('<p>本筆</p>');
    expect(mockJournalStore.get(other.id)?.notes).toBe('<p>目標帳戶那筆</p>');
  });

  it('不帶 accountId、只改日期：筆記仍在', async () => {
    const trade = mockTradeStore.create('acct-datechange', input());
    mockJournalStore.save(trade.id, { notes: '<p>改日期前</p>', emotions: [], mistakes: [] });

    const { result } = renderMutations();
    result.current.update.mutate({ id: trade.id, input: input({ date: NEW_DATE }) });
    await waitFor(() => expect(result.current.update.isSuccess).toBe(true));

    expect(result.current.update.data?.date).toBe(NEW_DATE);
    expect(mockJournalStore.get(trade.id)?.notes).toBe('<p>改日期前</p>');
  });

  it('成功後只失效 trades，不再碰 journal 命名空間（沒有搬移就沒有快取要失效）', async () => {
    const trade = mockTradeStore.create('acct-plain-edit', input());
    mockJournalStore.save(trade.id, { notes: '<p>x</p>', emotions: [], mistakes: [] });

    const { result, invalidateSpy } = renderMutations();
    result.current.update.mutate({ id: trade.id, input: input({ entry: 21400, exit: 21460 }) });
    await waitFor(() => expect(result.current.update.isSuccess).toBe(true));

    expect(result.current.update.data?.entry).toBe(21400);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['trades'] });
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: journalKeys.root });
  });

  it('找不到交易：拋一般錯誤', async () => {
    const { result } = renderMutations();
    result.current.update.mutate({ id: 'does-not-exist', input: input() });
    await waitFor(() => expect(result.current.update.isError).toBe(true));
  });
});

describe('useTradeMutations.remove — mock 模式', () => {
  beforeEach(() => useToastStore.setState({ messages: [] }));

  it('這筆有筆記：journalDeleted 為 true、筆記被清掉、journal 命名空間失效', async () => {
    const trade = mockTradeStore.create('acct-remove-with-journal', input());
    mockJournalStore.save(trade.id, { notes: '<p>x</p>', emotions: [], mistakes: [] });

    const { result, invalidateSpy } = renderMutations();
    result.current.remove.mutate(trade.id);
    await waitFor(() => expect(result.current.remove.isSuccess).toBe(true));

    expect(result.current.remove.data).toEqual({ journalDeleted: true });
    expect(mockJournalStore.get(trade.id)).toBeNull();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: journalKeys.root });
    // 文案照 journalDeleted 走：有筆記被連帶刪除才告知。
    expect(useToastStore.getState().messages.map((m) => m.text)).toEqual([i18n.t('toast.journalDeleted')]);
  });

  it('這筆沒有筆記：journalDeleted 為 false、不失效 journal', async () => {
    const trade = mockTradeStore.create('acct-remove-no-journal', input());

    const { result, invalidateSpy } = renderMutations();
    result.current.remove.mutate(trade.id);
    await waitFor(() => expect(result.current.remove.isSuccess).toBe(true));

    expect(result.current.remove.data).toEqual({ journalDeleted: false });
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: journalKeys.root });
    expect(useToastStore.getState().messages).toEqual([]);
  });
});
