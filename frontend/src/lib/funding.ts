import type { AccountTransaction, TransactionType } from '@/types/transaction';
import type { Platform } from '@/types/trade';

/** 單筆上限與 API 的 TransactionValidationRules.MaxAmount 一致。 */
export const MAX_TRANSACTION_AMOUNT = 1_000_000;

/** 先檢查小數字串，小於一分的非零尾數不能在轉 number 時消失。 */
export function parseTransactionAmount(raw: string): number | null {
  if (!/^\d*(?:\.\d{0,2}0*)?$/.test(raw)) return null;
  const n = Number(raw);
  return n > 0 && n <= MAX_TRANSACTION_AMOUNT ? n : null;
}

/** Funding 頁頂部 KPI：總投入（費用絕對值加總）、總出金、淨現金流、ROI。 */
export interface FundingKpis {
  /** 總投入（正數，所有非 payout 類型金額絕對值加總）。 */
  totalCost: number;
  /** 總出金（正數，payout 加總）。 */
  totalPayout: number;
  /**
   * 淨現金流 = 總出金 − 總投入。**這是帳戶現金進出，不是交易損益。**
   *
   * 命名沿革（2026-07-28）：本欄位原名 `netPnl`，與 `metrics.ts` 的交易損益同名不同義。
   * 後果是同一個值在兩頁掛了兩種標籤——Dashboard 叫它「淨現金流」、資金帳本叫它「淨損益」，
   * 而資金帳本的「淨損益」與 Dashboard 的「淨損益」又指不同的量。改名即為讓這種混淆不可能再發生。
   * 交易損益請用 `metrics.ts` 的 `KpiSet.netPnl`，兩者不可互相代入。
   */
  netCashflow: number;
  /** ROI = 淨現金流 ÷ 總投入；沒有投入時無法計算。 */
  roi: number | null;
}

/** 由流水陣列計算 Funding KPI。 */
export function computeFundingKpis(transactions: AccountTransaction[]): FundingKpis {
  let costCents = 0;
  let payoutCents = 0;
  for (const tx of transactions) {
    const cents = Math.round(tx.amount * 100);
    if (tx.type === 'payout') payoutCents += cents;
    else costCents += Math.abs(cents);
  }
  const totalCost = costCents / 100;
  const totalPayout = payoutCents / 100;
  const netCashflow = (payoutCents - costCents) / 100;
  const roi = costCents > 0 ? (payoutCents - costCents) / costCents : null;
  return { totalCost, totalPayout, netCashflow, roi };
}

export interface AccountLookupEntry {
  accountId: string;
  accountName: string;
  platformId: string;
  platformName: string;
}

/** 由 platforms 清單建立 accountId → 帳戶／所屬 firm 資訊的查找表。 */
export function buildAccountLookup(platforms: Platform[]): Map<string, AccountLookupEntry> {
  const map = new Map<string, AccountLookupEntry>();
  for (const platform of platforms) {
    for (const account of platform.accounts) {
      map.set(account.id, {
        accountId: account.id,
        accountName: account.name,
        platformId: platform.id,
        platformName: platform.name,
      });
    }
  }
  return map;
}

export interface FundingFilters {
  month: string;
  type: TransactionType | 'costs' | '';
  query: string;
}

/** 換帳戶或刪除最後一筆時保留已選月份，避免未提示便回到全部期間。 */
export function fundingMonths(transactions: AccountTransaction[], selected: string): string[] {
  const months = new Set(transactions.map((tx) => tx.occurredOn.slice(0, 7)));
  if (selected) months.add(selected);
  return [...months].sort().reverse();
}

function normalize(text: string) {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** 只在目前勾選帳戶的流水中查找。金額、筆數、分組共用同一份結果，順序沿用帳本。 */
export function filterTransactions(transactions: AccountTransaction[], filters: FundingFilters, accounts: ReadonlyMap<string, string>) {
  const { type, month } = filters;
  const keyword = normalize(filters.query);
  return transactions.filter((tx) => {
    if (month && tx.occurredOn.slice(0, 7) !== month) return false;
    if (type === 'costs' ? tx.type === 'payout' : type && tx.type !== type) return false;
    return !keyword || normalize(accounts.get(tx.accountId) ?? '').includes(keyword)
      || normalize(tx.note ?? '').includes(keyword);
  });
}

export type FundingGroupBy = 'none' | 'firm' | 'account' | 'month';

export interface FundingGroup {
  /** 群組鍵：firm/account 為 platformId/accountId，month 為 yyyy-MM，none 固定為 'all'。 */
  key: string;
  /** 顯示用標籤：firm/account 為原文名稱（未翻譯，呼叫端自行套用語言對照），month 為 yyyy-MM。 */
  label: string;
  transactions: AccountTransaction[];
  kpis: FundingKpis;
}

/**
 * 依 firm／帳戶／月份分組流水並各自算出小計；`'none'` 回傳單一群組（全部流水，不分組）。
 * 群組內流水維持傳入順序（呼叫端已依日期排序時，分組內即維持該順序）。
 */
export function groupTransactions(
  transactions: AccountTransaction[],
  groupBy: FundingGroupBy,
  lookup: Map<string, AccountLookupEntry>,
): FundingGroup[] {
  if (groupBy === 'none') {
    if (transactions.length === 0) return [];
    return [{ key: 'all', label: '', transactions, kpis: computeFundingKpis(transactions) }];
  }

  const buckets = new Map<string, { label: string; transactions: AccountTransaction[] }>();
  for (const tx of transactions) {
    const info = lookup.get(tx.accountId);
    let key: string;
    let label: string;
    if (groupBy === 'firm') {
      key = info?.platformId ?? tx.accountId;
      label = info?.platformName ?? tx.accountId;
    } else if (groupBy === 'account') {
      key = tx.accountId;
      label = info?.accountName ?? tx.accountId;
    } else {
      key = tx.occurredOn.slice(0, 7);
      label = key;
    }
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.transactions.push(tx);
    } else {
      buckets.set(key, { label, transactions: [tx] });
    }
  }

  const groups: FundingGroup[] = [...buckets.entries()].map(([key, bucket]) => ({
    key,
    label: bucket.label,
    transactions: bucket.transactions,
    kpis: computeFundingKpis(bucket.transactions),
  }));

  if (groupBy === 'month') {
    groups.sort((a, b) => b.key.localeCompare(a.key)); // 月份新到舊
  } else {
    groups.sort((a, b) => a.label.localeCompare(b.label));
  }
  return groups;
}
