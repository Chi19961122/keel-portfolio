import type { Trade } from '@/types/trade';
import { getTradesForAccount } from './seededTrades';
import { buildMockTrade, type TradeFormInput } from './tradeForm';
import { mockJournalStore } from './mockJournalStore';

/**
 * 記憶體內的 mock 交易存放區（單一 session）。
 * 未設定 VITE_API_BASE_URL 時使用，讓新增/編輯/刪除可在前端獨立運作。
 * 各帳戶首次存取時以 seeded 假資料延遲初始化。
 */
const storeByAccount = new Map<string, Trade[]>();
let counter = 0;

function ensureAccount(accountId: string): Trade[] {
  let list = storeByAccount.get(accountId);
  if (!list) {
    list = getTradesForAccount(accountId);
    storeByAccount.set(accountId, list);
  }
  return list;
}

function sortByDateDesc(trades: Trade[]): Trade[] {
  return [...trades].sort((a, b) => b.date.localeCompare(a.date));
}

/** `mockTradeStore.update` 的結果，鏡射後端 `UpdateTradeOutcome`（不再有日記衝突）。 */
export type MockTradeUpdateResult = { status: 'ok'; trade: Trade } | { status: 'not-found' };

export const mockTradeStore = {
  getByAccounts(accountIds: string[]): Trade[] {
    return sortByDateDesc(accountIds.flatMap((id) => ensureAccount(id)));
  },

  create(accountId: string, input: TradeFormInput): Trade {
    const list = ensureAccount(accountId);
    const trade = buildMockTrade(accountId, input, `${accountId}#new${counter++}`);
    storeByAccount.set(accountId, sortByDateDesc([trade, ...list]));
    return trade;
  },

  /** 依 id 找交易（mock 摘要清單要由 tradeId 導出帳戶／商品／日期用）；找不到回 undefined。 */
  findById(id: string): Trade | undefined {
    for (const list of storeByAccount.values()) {
      const hit = list.find((t) => t.id === id);
      if (hit) return hit;
    }
    return undefined;
  },

  /**
   * 編輯交易；`targetAccountId` 有值代表要搬到那個帳戶（空值＝留在原帳戶）。
   *
   * 筆記以 tradeId 為鍵、交易 id 不變，所以改帳戶／商品／日期後筆記自動跟著走，
   * 這裡完全不碰 `mockJournalStore`（沒有搬移、沒有衝突）。
   */
  update(id: string, input: TradeFormInput, targetAccountId?: string): MockTradeUpdateResult {
    for (const [accountId, list] of storeByAccount) {
      const existing = list.find((t) => t.id === id);
      if (!existing) continue;

      const newAccountId = targetAccountId ? targetAccountId : accountId;
      const updated = buildMockTrade(newAccountId, input, id, existing);

      if (newAccountId === accountId) {
        storeByAccount.set(accountId, sortByDateDesc(list.map((t) => (t.id === id ? updated : t))));
        return { status: 'ok', trade: updated };
      }

      // 從舊桶移除、插進新桶並重排。
      storeByAccount.set(accountId, sortByDateDesc(list.filter((t) => t.id !== id)));
      const targetList = ensureAccount(newAccountId);
      storeByAccount.set(newAccountId, sortByDateDesc([updated, ...targetList]));
      return { status: 'ok', trade: updated };
    }
    return { status: 'not-found' };
  },

  /**
   * 刪除交易，連帶刪除該筆交易的筆記；`journalDeleted` 鏡射後端：「這筆交易刪除前有沒有一篇筆記」。
   * 這裡是唯一算過這件事的地方，`useTradeMutations` 的 mock 分支不得自行重算或猜測。
   */
  remove(id: string): { removed: boolean; journalDeleted: boolean } {
    for (const [accountId, list] of storeByAccount) {
      if (!list.some((t) => t.id === id)) continue;
      storeByAccount.set(accountId, list.filter((t) => t.id !== id));
      return { removed: true, journalDeleted: mockJournalStore.delete(id) };
    }
    return { removed: false, journalDeleted: false };
  },
};
