import type { DailySummary } from './dailySummary';

/**
 * 記憶體內的 mock 每日總結存放區（單一 session、per-date）。
 * 未設定 VITE_API_BASE_URL 時使用，讓每日總結編輯可在前端獨立運作。
 * 空白起手鐵律：不 seed 任何假總結／假情緒（見 ENGINEERING_SYSTEM 健檢教訓）。
 */
const store = new Map<string, DailySummary>();

export const mockDailyStore = {
  get(date: string): DailySummary | null {
    return store.get(date) ?? null;
  },
  save(summary: DailySummary): void {
    store.set(summary.entryDate, summary);
  },
  /** 列舉全部每日總結（供 feed 清單；依呼叫端排序）。 */
  entries(): DailySummary[] {
    return [...store.values()];
  },
};
