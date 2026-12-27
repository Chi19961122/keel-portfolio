import { useQuery } from '@tanstack/react-query';
import type { Trade } from '@/types/trade';
import { useLocalDate } from '@/lib/useLocalDate';
import { apiFetch } from '@/lib/apiClient';
import { API_BASE_URL } from '@/lib/apiConfig';
import { mockJournalStore } from '@/lib/mockJournalStore';
import { mockTradeStore } from '@/lib/mockTradeStore';
import { journalKeys } from './queryKeys';

async function missingJournals(accounts: string[], date: string, signal: AbortSignal): Promise<Trade[]> {
  if (!API_BASE_URL) {
    return mockTradeStore.getByAccounts(accounts).filter((trade) =>
      trade.date === date && !mockJournalStore.get(trade.id));
  }
  const query = new URLSearchParams(accounts.map((id) => ['accountIds', id]));
  const res = await apiFetch(`/api/trades/missing-journal/${date}?${query}`, { signal });
  if (!res.ok) throw new Error(`取得待寫交易失敗：${res.status}`);
  return res.json();
}

/** 已知當天無交易就略過。沒有整份交易清單的頁面，直接向伺服器查詢當日缺筆記的交易。 */
export function useJournalReminder(accountIds: string[], history?: Trade[]) {
  const date = useLocalDate();
  const accounts = [...accountIds].sort();
  const enabled = accounts.length > 0 && (!history || history.some((trade) => trade.date === date));
  const { data, isSuccess } = useQuery({
    queryKey: journalKeys.reminder(date, accounts),
    enabled,
    staleTime: 60 * 1000,
    queryFn: ({ signal }) => missingJournals(accounts, date, signal),
  });
  // 停用查詢時 TanStack Query 仍會回傳上次資料，最後一筆移走後不可沿用舊數量。
  const missingTrades = enabled && isSuccess ? data : [];
  return { isSuccess, data: { missingCount: missingTrades.length, missingTrades } };
}
