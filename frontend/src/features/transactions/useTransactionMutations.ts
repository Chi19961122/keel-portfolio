import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AccountTransaction, TransactionType } from '@/types/transaction';
import { mockTransactionStore } from '@/lib/mockTransactionStore';
import { API_BASE_URL } from '@/lib/apiConfig';
import { apiFetch } from '@/lib/apiClient';
import { isWriteConflict, throwIfNotOk, writeUnconfirmed } from '@/lib/apiError';

/** 表單輸入：金額一律正數，符號由後端／mock 依 type 決定（與後端 API 契約一致）。 */
export interface TransactionFormInput {
  type: TransactionType;
  amount: number;
  occurredOn: string;
  note?: string | null;
}

interface CreateVars {
  requestId: string;
  accountId: string;
  input: TransactionFormInput;
}

interface UpdateVars {
  id: string;
  input: TransactionFormInput;
}

async function apiCreate(vars: CreateVars): Promise<AccountTransaction> {
  const res = await apiFetch('/api/transactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountId: vars.accountId, ...vars.input, requestId: vars.requestId }),
  });
  await throwIfNotOk(res, '新增流水失敗');
  return (await res.json()) as AccountTransaction;
}

async function apiUpdate(vars: UpdateVars): Promise<AccountTransaction> {
  const res = await apiFetch(`/api/transactions/${vars.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(vars.input),
  });
  await throwIfNotOk(res, '更新流水失敗');
  return (await res.json()) as AccountTransaction;
}

async function apiDelete(id: string): Promise<void> {
  const res = await apiFetch(`/api/transactions/${id}`, { method: 'DELETE' });
  await throwIfNotOk(res, '刪除流水失敗');
}

/**
 * 資金帳本流水的新增／編輯／刪除。API 模式打後端；mock 模式改本地存放區。
 * 成功後一律 invalidate ['transactions'] query 讓 Funding 頁與 Dashboard Net Cashflow 卡刷新。
 */
export function useTransactionMutations() {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['transactions'] });

  const create = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (vars: CreateVars) => {
      if (API_BASE_URL) return apiCreate(vars);
      return mockTransactionStore.create(vars.accountId, vars.input);
    },
    onSuccess: invalidate,
    onError: (err) => {
      // 已送出但回應中斷，關閉表單後也要能核對實際結果。只刷新讀取，不自動重送。
      if (writeUnconfirmed(err) || isWriteConflict(err)) void invalidate();
    },
  });

  const update = useMutation({
    networkMode: 'always',
    mutationFn: async (vars: UpdateVars) => {
      if (API_BASE_URL) return apiUpdate(vars);
      const updated = mockTransactionStore.update(vars.id, vars.input);
      if (!updated) throw new Error(`找不到流水：${vars.id}`);
      return updated;
    },
    onSuccess: invalidate,
  });

  const remove = useMutation({
    networkMode: 'always',
    mutationFn: async (id: string) => {
      if (API_BASE_URL) return apiDelete(id);
      mockTransactionStore.remove(id);
    },
    onSuccess: invalidate,
  });

  return { create, update, remove };
}
