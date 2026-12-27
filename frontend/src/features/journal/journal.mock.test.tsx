// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { mockTradeStore } from '@/lib/mockTradeStore';
import { mockJournalStore } from '@/lib/mockJournalStore';
import { setTodayForTesting } from '@/lib/today';
import { useJournal } from './useJournal';
import { useJournalMutation } from './useJournalMutation';
import { useAllJournals } from './useAllJournals';
import { useJournalReminder } from './useJournalReminder';
import type { TradeFormInput } from '@/lib/tradeForm';

/**
 * 逐筆交易筆記的 mock 模式（未設定 VITE_API_BASE_URL）：mockJournalStore 以 tradeId 為鍵，
 * 摘要清單的帳戶／商品／日期由 mockTradeStore 的交易導出（與後端摘要一致）。
 * 每個 it 用獨立 accountId，避免共用模組層級 Map 汙染。
 */

function input(overrides: Partial<TradeFormInput> = {}): TradeFormInput {
  return { sym: 'MNQ', side: 'Long', entry: 21500, exit: 21550, qty: 1, date: '2019-03-05', tags: [], ...overrides };
}

function makeWrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { wrapper };
}

afterEach(() => setTodayForTesting(null));

describe('mock 模式的交易筆記', () => {
  it('沒寫過 → useJournal 回 null；mutation 存檔後只影響該 tradeId，同日同商品的另一筆不受影響', async () => {
    const t1 = mockTradeStore.create('acct-mock-rw', input());
    const t2 = mockTradeStore.create('acct-mock-rw', input());
    const { wrapper } = makeWrapper();

    const read1 = renderHook(() => useJournal(t1.id, true), { wrapper });
    await waitFor(() => expect(read1.result.current.isFetched).toBe(true));
    expect(read1.result.current.data).toBeNull();

    const write = renderHook(() => useJournalMutation(), { wrapper });
    const entry = { notes: '<p>t1</p>', emotions: ['Calm'], mistakes: [] };
    write.result.current.mutate({ tradeId: t1.id, entry });
    await waitFor(() => expect(write.result.current.isSuccess).toBe(true));

    expect(mockJournalStore.get(t1.id)).toEqual(entry);
    expect(mockJournalStore.get(t2.id)).toBeNull();
  });

  it('useAllJournals 由交易導出帳戶／商品／日期、算摘要與截圖數；對不到交易的筆記略過', async () => {
    const t1 = mockTradeStore.create('acct-mock-all', input({ sym: 'MES', date: '2019-03-07' }));
    mockJournalStore.save(t1.id, { notes: '<p>hello</p>', emotions: ['FOMO'], mistakes: [] });
    mockJournalStore.save('ghost-trade', { notes: '<p>orphan</p>', emotions: [], mistakes: [] });
    const { wrapper } = makeWrapper();

    const { result } = renderHook(() => useAllJournals(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    const mine = result.current.data?.filter((j) => j.accountId === 'acct-mock-all');
    expect(mine).toEqual([
      {
        tradeId: t1.id,
        accountId: 'acct-mock-all',
        symbol: 'MES',
        date: '2019-03-07',
        emotions: ['FOMO'],
        mistakes: [],
        noteSnippet: 'hello',
        noteTruncated: false,
        screenshotCount: 0,
      },
    ]);
    expect(result.current.data?.some((j) => j.tradeId === 'ghost-trade')).toBe(false);
  });

  it('提醒：今天的交易沒有筆記才算缺（以交易為單位）', async () => {
    // 在前一年建立帳戶種子，讓待查的日期只有兩筆明確建立的同商品交易。
    setTodayForTesting(new Date(2025, 9, 24));
    const a = mockTradeStore.create('acct-mock-rem', input({ date: '2026-10-24' }));
    const b = mockTradeStore.create('acct-mock-rem', input({ date: '2026-10-24' }));
    setTodayForTesting(new Date(2026, 9, 24));
    mockJournalStore.save(a.id, { notes: '', emotions: [], mistakes: [] });
    const { wrapper } = makeWrapper();

    const { result } = renderHook(() => useJournalReminder(['acct-mock-rem'], [a, b]), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data?.missingTrades.map((t) => t.id)).toEqual([b.id]);
  });
});
