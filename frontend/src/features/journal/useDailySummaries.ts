import { useQuery } from '@tanstack/react-query';
import type { DailySummaryListItem } from '@/lib/dailySummary';
import { countScreenshots, notePreview } from '@/lib/dailySummary';
import { mockDailyStore } from '@/lib/mockDailyStore';
import { API_BASE_URL } from '@/lib/apiConfig';
import { apiFetch } from '@/lib/apiClient';
import { journalKeys, summaryPolicy } from './queryKeys';

async function fetchDailySummaries(): Promise<DailySummaryListItem[]> {
  if (API_BASE_URL) {
    const res = await apiFetch('/api/journal/daily');
    if (res.ok === false) throw new Error(`取得每日總結清單失敗：${res.status}`);
    return (await res.json()) as DailySummaryListItem[];
  }
  return mockDailyStore.entries().map((s) => ({
    entryDate: s.entryDate,
    mood: s.mood,
    screenshotCount: countScreenshots(s.notes),
    ...notePreview(s.notes),
  }));
}

/** 取得自己的全部每日總結清單（Journal feed 用；API/mock 雙模式）。 */
export function useDailySummaries() {
  return useQuery({
    ...summaryPolicy,
    queryKey: journalKeys.dailies(),
    queryFn: fetchDailySummaries,
  });
}
