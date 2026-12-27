import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/apiClient';
import { API_BASE_URL } from '@/lib/apiConfig';
import { plainNoteText } from '@/lib/dailySummary';
import { mockDailyStore } from '@/lib/mockDailyStore';
import { mockJournalStore } from '@/lib/mockJournalStore';
import { mockTradeStore } from '@/lib/mockTradeStore';
import { journalKeys } from './queryKeys';

type NoteText = Record<string, string>;

async function getText(path: string, signal: AbortSignal): Promise<NoteText> {
  const response = await apiFetch('/api/journal/text/' + path, { signal });
  if (!response.ok) throw new Error(`讀取筆記全文失敗：${response.status}`);
  const data = await response.json();
  if (!data || typeof data !== 'object' || Array.isArray(data)
    || Object.values(data).some((value) => typeof value !== 'string')) {
    throw new Error('筆記全文格式不正確');
  }
  return data;
}

async function tradeText(accounts: string[], signal: AbortSignal): Promise<NoteText> {
  if (API_BASE_URL) {
    const query = new URLSearchParams(accounts.map((id) => ['accountIds', id]));
    return getText(`trades?${query}`, signal);
  }
  const selected = new Set(mockTradeStore.getByAccounts(accounts).map((trade) => trade.id));
  return Object.fromEntries(mockJournalStore.entries()
    .filter(({ tradeId }) => selected.has(tradeId))
    .map(({ tradeId, entry }) => [tradeId, plainNoteText(entry.notes) ?? '']));
}

async function dailyText(signal: AbortSignal): Promise<NoteText> {
  if (API_BASE_URL) return getText('daily', signal);
  return Object.fromEntries(mockDailyStore.entries().map((entry) => [entry.entryDate, plainNoteText(entry.notes) ?? '']));
}

/** 沒有截斷就不查全文。查詢快取與編輯共用失效前綴，關鍵字只在本頁比對。 */
export function useJournalText(accountIds: string[], needTrade: boolean, needDaily: boolean) {
  const accounts = [...accountIds].sort();
  const trade = useQuery({
    queryKey: journalKeys.tradeText(accounts),
    enabled: needTrade && accounts.length > 0,
    queryFn: ({ signal }) => tradeText(accounts, signal),
    staleTime: 60_000,
  });
  const daily = useQuery({
    queryKey: journalKeys.dailyText(),
    enabled: needDaily,
    queryFn: ({ signal }) => dailyText(signal),
    staleTime: 60_000,
  });
  return { trade, daily };
}
