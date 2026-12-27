import { useQuery } from '@tanstack/react-query';
import type { DailySummary } from '@/lib/dailySummary';
import { mockDailyStore } from '@/lib/mockDailyStore';
import { API_BASE_URL } from '@/lib/apiConfig';
import { apiFetch } from '@/lib/apiClient';
import { journalKeys } from './queryKeys';

async function fetchFromApi(date: string): Promise<DailySummary | null> {
  const res = await apiFetch(`/api/journal/daily/${encodeURIComponent(date)}`);
  if (res.status === 404) return null;
  if (res.ok === false) throw new Error(`取得每日總結失敗：${res.status}`);
  const data = (await res.json()) as DailySummary;
  return { entryDate: data.entryDate, mood: data.mood, notes: data.notes };
}

/** 取得單日每日總結（API/mock 雙模式；無資料回傳 null）。 */
export async function fetchDailySummary(date: string): Promise<DailySummary | null> {
  if (API_BASE_URL) return fetchFromApi(date);
  return mockDailyStore.get(date);
}

/**
 * 取得指定日期的每日總結；無資料回傳 null（由呼叫端套用空白起手）。
 * enabled 為 false 時不查詢（編輯器關閉時）。
 */
export function useDailySummary(date: string | null, enabled: boolean) {
  return useQuery({
    queryKey: journalKeys.daily(date),
    enabled: enabled && date !== null,
    queryFn: () => fetchDailySummary(date as string),
  });
}
