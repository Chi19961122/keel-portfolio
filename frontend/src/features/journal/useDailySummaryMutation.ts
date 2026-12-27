import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { DailySummary } from '@/lib/dailySummary';
import { mockDailyStore } from '@/lib/mockDailyStore';
import { API_BASE_URL } from '@/lib/apiConfig';
import { apiFetch } from '@/lib/apiClient';
import { throwIfNotOk } from '@/lib/apiError';
import { journalKeys } from './queryKeys';

export interface SaveDailySummaryVars {
  date: string;
  mood: string | null;
  notes: string | null;
}

async function saveToApi(vars: SaveDailySummaryVars): Promise<void> {
  const res = await apiFetch(`/api/journal/daily/${encodeURIComponent(vars.date)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mood: vars.mood, notes: vars.notes }),
  });
  // 與日記同形狀的 ValidationProblemDetails（同樣 key 住 errors.Notes）。
  await throwIfNotOk(res, '儲存每日總結失敗');
}

/**
 * 儲存每日總結。API 模式打後端 PUT /api/journal/daily/{date}，mock 模式寫本地存放區。
 * 成功後更新該日與清單的 query cache。
 */
export function useDailySummaryMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    // 離線時立即回報失敗，保留草稿交由使用者重試，避免關窗一直等待回線。
    networkMode: 'always',
    retry: false,
    mutationFn: async (vars: SaveDailySummaryVars) => {
      if (API_BASE_URL) {
        await saveToApi(vars);
      } else {
        mockDailyStore.save({ entryDate: vars.date, mood: vars.mood, notes: vars.notes });
      }
      return vars;
    },
    onSuccess: (vars) => {
      const entry: DailySummary = { entryDate: vars.date, mood: vars.mood, notes: vars.notes };
      queryClient.setQueryData(journalKeys.daily(vars.date), entry);
      // 同樣失效整個命名空間，理由見 queryKeys.ts。
      void queryClient.invalidateQueries({ queryKey: journalKeys.root });
    },
  });
}
