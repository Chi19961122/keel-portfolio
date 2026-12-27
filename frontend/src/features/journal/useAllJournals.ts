import { useQuery } from '@tanstack/react-query';
import type { JournalSummary } from '@/lib/behavior';
import { notePreview, countScreenshots } from '@/lib/dailySummary';
import { mockJournalStore } from '@/lib/mockJournalStore';
import { mockTradeStore } from '@/lib/mockTradeStore';
import { API_BASE_URL } from '@/lib/apiConfig';
import { apiFetch } from '@/lib/apiClient';
import { journalKeys, summaryPolicy } from './queryKeys';

/** 取得全部交易筆記摘要（API/mock 雙模式）。 */
export async function fetchAllJournals(): Promise<JournalSummary[]> {
  if (API_BASE_URL) {
    const res = await apiFetch('/api/journal/trades');
    if (res.ok === false) throw new Error(`取得交易筆記清單失敗：${res.status}`);
    return (await res.json()) as JournalSummary[];
  }
  // mock：帳戶／商品／日期由所屬交易導出（與後端摘要一致）；對不到交易的筆記略過。
  return mockJournalStore.entries().flatMap(({ tradeId, entry }) => {
    const trade = mockTradeStore.findById(tradeId);
    if (trade === undefined) return [];
    return [
      {
        tradeId,
        accountId: trade.accountId,
        symbol: trade.sym,
        date: trade.date,
        emotions: entry.emotions,
        mistakes: entry.mistakes,
        ...notePreview(entry.notes),
        screenshotCount: countScreenshots(entry.notes),
      },
    ];
  });
}

/** 取得自己的全部交易筆記摘要（行為分析／feed 用；API/mock 雙模式）。 */
export function useAllJournals() {
  return useQuery({
    ...summaryPolicy,
    queryKey: journalKeys.all(),
    queryFn: fetchAllJournals,
  });
}
