import type { AccountTransaction, TransactionType } from '@/types/transaction';
import { SEED_TRANSACTIONS } from './seededTransactions';

/**
 * 記憶體內的 mock 資金帳本流水存放區（單一 session，未設定 VITE_API_BASE_URL 時使用）。
 * 比照 mockTradeStore：符號一律由 store 依 type 決定（費用為負、payout 為正），
 * 呼叫端（表單）一律傳正數金額，與後端 API 收正數金額的約定一致。
 */
let store: AccountTransaction[] = SEED_TRANSACTIONS.map((tx) => ({ ...tx }));
let counter = 0;

function signedAmount(type: TransactionType, amount: number): number {
  return type === 'payout' ? Math.abs(amount) : -Math.abs(amount);
}

function sortByDateDesc(list: AccountTransaction[]): AccountTransaction[] {
  return [...list].sort((a, b) => b.occurredOn.localeCompare(a.occurredOn));
}

export interface TransactionInput {
  type: TransactionType;
  /** 正數金額；符號由 store 依 type 決定。 */
  amount: number;
  occurredOn: string;
  note?: string | null;
}

export const mockTransactionStore = {
  getAll(): AccountTransaction[] {
    return sortByDateDesc(store);
  },

  /** accountIds 留空＝取得全部（比照後端 TransactionQueryParameter 未帶 accountIds 的語意）。 */
  getByAccounts(accountIds: string[]): AccountTransaction[] {
    const all = this.getAll();
    return accountIds.length ? all.filter((tx) => accountIds.includes(tx.accountId)) : all;
  },

  create(accountId: string, input: TransactionInput): AccountTransaction {
    const tx: AccountTransaction = {
      id: `tx-new${counter++}`,
      accountId,
      type: input.type,
      amount: signedAmount(input.type, input.amount),
      occurredOn: input.occurredOn,
      note: input.note ?? null,
    };
    store = [tx, ...store];
    return tx;
  },

  update(id: string, input: TransactionInput): AccountTransaction | null {
    let updated: AccountTransaction | null = null;
    store = store.map((tx) => {
      if (tx.id !== id) return tx;
      updated = {
        ...tx,
        type: input.type,
        amount: signedAmount(input.type, input.amount),
        occurredOn: input.occurredOn,
        note: input.note ?? null,
      };
      return updated;
    });
    return updated;
  },

  remove(id: string): boolean {
    const before = store.length;
    store = store.filter((tx) => tx.id !== id);
    return store.length < before;
  },
};
