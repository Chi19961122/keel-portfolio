import { skipToken, useQuery } from '@tanstack/react-query';
import type { AccountTransaction } from '@/types/transaction';
import { mockTransactionStore } from '@/lib/mockTransactionStore';
import { API_BASE_URL, PORTFOLIO } from '@/lib/apiConfig';
import { apiFetch } from '@/lib/apiClient';

async function fetchTransactionsFromApi(accountIds: string[]): Promise<AccountTransaction[]> {
  const query = accountIds.map((id) => `accountIds=${encodeURIComponent(id)}`).join('&');
  const res = await apiFetch(`/api/transactions${query ? `?${query}` : ''}`);
  if (res.ok === false) {
    throw new Error(`取得資金帳本流水失敗：${res.status}`);
  }
  return (await res.json()) as AccountTransaction[];
}

async function fetchTransactions(accountIds: string[]): Promise<AccountTransaction[]> {
  if (API_BASE_URL) return fetchTransactionsFromApi(accountIds);
  return mockTransactionStore.getByAccounts(accountIds);
}

/**
 * 取得資金帳本流水。
 * Funding 頁與 Dashboard Net Cashflow 卡都帶入 Topbar 選取帳戶（與全站篩選慣例一致，
 * 兩頁數字才會相等——B4 驗收要件）；`accountIds` 留空＝取得使用者全部流水。
 */
export function useTransactions(accountIds: string[] = []) {
  return useQuery({
    queryKey: ['transactions', [...accountIds].sort()],
    queryFn: PORTFOLIO ? skipToken : () => fetchTransactions(accountIds),
    staleTime: 5 * 60 * 1000,
  });
}
