import { useQuery } from '@tanstack/react-query';
import type { JournalEntry } from '@/lib/journal';
import { mockJournalStore } from '@/lib/mockJournalStore';
import { API_BASE_URL } from '@/lib/apiConfig';
import { apiFetch } from '@/lib/apiClient';
import { journalKeys } from './queryKeys';

async function fetchFromApi(tradeId: string): Promise<JournalEntry | null> {
  const res = await apiFetch(`/api/journal/trades/${encodeURIComponent(tradeId)}`);
  // 404 = 這筆交易還沒寫過筆記（後端對「交易不存在／別人的／沒寫過」回應逐字相同），
  // 不是錯誤：回 null 讓編輯器以空白筆記起手。
  if (res.status === 404) return null;
  if (res.ok === false) throw new Error(`取得交易筆記失敗：${res.status}`);
  const data = (await res.json()) as JournalEntry;
  return { notes: data.notes, emotions: data.emotions, mistakes: data.mistakes };
}

/** 取得單筆交易的筆記（API/mock 雙模式；沒寫過回傳 null）。 */
export async function fetchJournal(tradeId: string): Promise<JournalEntry | null> {
  if (API_BASE_URL) return fetchFromApi(tradeId);
  return mockJournalStore.get(tradeId);
}

/**
 * 取得指定交易的筆記；無儲存資料時回傳 null（由呼叫端套用預設）。
 * enabled 為 false 時不查詢（modal 關閉時）。
 */
export function useJournal(tradeId: string, enabled: boolean) {
  return useQuery({
    queryKey: journalKeys.entry(tradeId),
    enabled,
    queryFn: () => fetchJournal(tradeId),
  });
}
