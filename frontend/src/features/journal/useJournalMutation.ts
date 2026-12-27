import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { JournalEntry } from '@/lib/journal';
import { mockJournalStore } from '@/lib/mockJournalStore';
import { API_BASE_URL } from '@/lib/apiConfig';
import { apiFetch } from '@/lib/apiClient';
import { throwIfNotOk } from '@/lib/apiError';
import { journalKeys } from './queryKeys';

export interface SaveJournalVars {
  /** 筆記所屬的交易 id。 */
  tradeId: string;
  entry: JournalEntry;
}

async function saveToApi(vars: SaveJournalVars): Promise<void> {
  const res = await apiFetch(`/api/journal/trades/${encodeURIComponent(vars.tradeId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      notes: vars.entry.notes,
      emotions: vars.entry.emotions,
      mistakes: vars.entry.mistakes,
    }),
  });
  // 帶出後端的欄位訊息（例如 notes 超過長度上限），讓編輯器能顯示真正的原因。
  await throwIfNotOk(res, '儲存交易筆記失敗');
}

/**
 * 儲存交易筆記。API 模式打後端 PUT，mock 模式寫本地存放區。
 * 成功後更新該筆的 query cache。
 */
export function useJournalMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    // 離線時立即回報失敗，保留草稿交由使用者重試，避免關窗一直等待回線。
    networkMode: 'always',
    retry: false,
    mutationFn: async (vars: SaveJournalVars) => {
      if (API_BASE_URL) {
        await saveToApi(vars);
      } else {
        mockJournalStore.save(vars.tradeId, vars.entry);
      }
      return vars;
    },
    onSuccess: (vars) => {
      queryClient.setQueryData(journalKeys.entry(vars.tradeId), vars.entry);
      // 失效整個 journal 命名空間：行為分析聚合、鈴鐺提醒、每日總結清單都依賴日記，
      // 而**未來新增的讀取路徑也會自動涵蓋**。原本只失效 ['journalAll']，
      // 於是寫完筆記後鈴鐺仍顯示 1——當時的註解只想到行為分析。理由見 queryKeys.ts。
      void queryClient.invalidateQueries({ queryKey: journalKeys.root });
    },
  });
}
