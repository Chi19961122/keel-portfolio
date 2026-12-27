import type { JournalEntry } from './journal';

/**
 * 記憶體內的 mock 交易筆記存放區（單一 session，不持久化；重新整理即清空，
 * 因此沒有舊格式資料需要遷移）。以 tradeId 為鍵，一筆交易至多一篇。
 * 未設定 VITE_API_BASE_URL 時使用，讓筆記編輯可在前端獨立運作。
 */
const store = new Map<string, JournalEntry>();

export const mockJournalStore = {
  get(tradeId: string): JournalEntry | null {
    return store.get(tradeId) ?? null;
  },
  save(tradeId: string, entry: JournalEntry): void {
    store.set(tradeId, entry);
  },
  /**
   * 刪除指定交易的筆記；回傳是否真的刪到東西（鏡射後端 `journalDeleted`：
   * 「這筆交易刪除前有沒有一篇筆記」）。供 mockTradeStore 刪除交易時連帶清掉用。
   */
  delete(tradeId: string): boolean {
    return store.delete(tradeId);
  },
  /** 列舉全部筆記（供行為分析聚合與匯出）。 */
  entries(): { tradeId: string; entry: JournalEntry }[] {
    return [...store.entries()].map(([tradeId, entry]) => ({ tradeId, entry }));
  },
};
