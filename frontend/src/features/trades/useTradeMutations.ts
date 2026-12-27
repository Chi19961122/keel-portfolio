import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Trade } from '@/types/trade';
import type { TradeFormInput } from '@/lib/tradeForm';
import { mockTradeStore } from '@/lib/mockTradeStore';
import { API_BASE_URL } from '@/lib/apiConfig';
import { apiFetch } from '@/lib/apiClient';
import { journalKeys } from '@/features/journal/queryKeys';
import { useToastStore } from '@/store/toastStore';
import { findInstrument } from '@/lib/instruments';
import { isWriteConflict, throwIfNotOk, writeUnconfirmed } from '@/lib/apiError';

interface CreateVars {
  requestId: string;
  accountId: string;
  input: TradeFormInput;
}

export interface UpdateVars {
  id: string;
  input: TradeFormInput;
  /**
   * 要把這筆交易搬去的帳戶（**選填**）。
   *
   * 「帳戶有沒有被改」的判準只存在於一個地方——`AddEditTradeModal.handleSave` 比對
   * `accountId !== editing.accountId`。這一層**不重新判斷**：兩個地方各判一次，
   * 遲早會對「帳戶已刪、使用者沒動下拉」這類邊界得出不同答案，而錯的那一次是把交易
   * 靜默搬到別的帳戶。有值就送、沒值就不送，就這樣。
   */
  accountId?: string;
}

interface ImportVars {
  requestId: string;
  accountId: string;
  trades: (TradeFormInput & { destinationAccountId?: string })[];
}

/**
 * 匯入結果：新增筆數之外，額外回報「代號對不到商品規格」的統計（見 `lib/instruments.ts`
 * 的正規化候選比對）——1× 對股票是正確的，但對「寫法未被正規化涵蓋」的商品代號就是
 * 靜默錯價，因此呼叫端必須把這個資訊明確告訴使用者，不可以讓 fallback 無聲發生。
 */
export interface ImportResult {
  imported: number;
  catalogTags?: string[];
  unmatchedRowCount: number;
  unmatchedSymbols: string[];
}

/** 計算輸入清單裡「代號對不到 instruments 規格」的統計（mock 模式與 API 回應解析共用）。 */
function computeUnmatched(trades: TradeFormInput[]): Pick<ImportResult, 'unmatchedRowCount' | 'unmatchedSymbols'> {
  const symbols: string[] = [];
  let count = 0;
  for (const tr of trades) {
    if (findInstrument(tr.sym) === undefined) {
      count += 1;
      const sym = tr.sym.trim().toUpperCase();
      if (!symbols.includes(sym)) symbols.push(sym);
    }
  }
  return { unmatchedRowCount: count, unmatchedSymbols: symbols };
}

async function apiCreate(vars: CreateVars): Promise<Trade> {
  const res = await apiFetch('/api/trades', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountId: vars.accountId, ...vars.input, requestId: vars.requestId }),
  });
  await throwIfNotOk(res, '新增交易失敗');
  return (await res.json()) as Trade;
}

async function apiUpdate(vars: UpdateVars): Promise<Trade> {
  const res = await apiFetch(`/api/trades/${vars.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    // accountId 有值才併進 body：不送＝沿用原帳戶（後端契約），送 undefined 會被
    // JSON.stringify 直接省略、送空字串則要靠後端多做一次正規化，都不如不送乾淨。
    body: JSON.stringify(vars.accountId ? { ...vars.input, accountId: vars.accountId } : vars.input),
  });
  await throwIfNotOk(res, '更新交易失敗');
  return (await res.json()) as Trade;
}

/** 刪除交易的結果：`journalDeleted` 告訴呼叫端這次刪除有沒有連帶刪掉日記。 */
export interface DeleteTradeResult {
  journalDeleted: boolean;
}

/**
 * 解析刪除交易回應的 `journalDeleted` 旗標。
 *
 * 向下相容：body 解析失敗（例如舊版後端仍回 204 無內容、或回應根本沒有這個欄位）
 * 一律視為 `false`，不 throw——這個旗標只是「照實顯示」用的錦上添花，
 * 不該讓相容性問題擋掉「刪除本身已經成功」這件事。
 */
export async function parseDeleteResult(res: Response): Promise<DeleteTradeResult> {
  try {
    const data = (await res.json()) as { journalDeleted?: unknown };
    return { journalDeleted: data.journalDeleted === true };
  } catch {
    return { journalDeleted: false };
  }
}

async function apiDelete(id: string): Promise<DeleteTradeResult> {
  const res = await apiFetch(`/api/trades/${id}`, { method: 'DELETE' });
  await throwIfNotOk(res, '刪除交易失敗');
  return parseDeleteResult(res);
}

async function apiImport(vars: ImportVars): Promise<ImportResult> {
  const res = await apiFetch('/api/trades/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestId: vars.requestId, accountId: vars.accountId, trades: vars.trades }),
  });
  await throwIfNotOk(res, '匯入交易失敗');
  const payload = (await res.json()) as ImportResult;
  return {
    imported: payload.imported,
    catalogTags: payload.catalogTags,
    unmatchedRowCount: payload.unmatchedRowCount,
    unmatchedSymbols: payload.unmatchedSymbols,
  };
}

/**
 * 交易的新增／編輯／刪除。API 模式打後端；mock 模式改本地存放區。
 * 成功後一律 invalidate ['trades'] query 讓各畫面刷新。
 */
export function useTradeMutations() {
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const showToast = useToastStore((s) => s.show);
  const invalidateTrades = () => queryClient.invalidateQueries({ queryKey: ['trades'] });
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: journalKeys.reminders });
    return invalidateTrades();
  };

  const create = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (vars: CreateVars) => {
      if (API_BASE_URL) return apiCreate(vars);
      return mockTradeStore.create(vars.accountId, vars.input);
    },
    onSuccess: invalidate,
    onError: (err) => {
      // 已送出但回應中斷，關閉表單後也要能核對實際結果。只刷新讀取，不自動重送。
      if (writeUnconfirmed(err) || isWriteConflict(err)) void invalidate();
    },
  });

  // 單筆筆記仍跟著 tradeId，摘要的帳戶、商品及日期則由交易推導，要一併刷新。
  const update = useMutation({
    networkMode: 'always',
    mutationFn: async (vars: UpdateVars): Promise<Trade> => {
      if (API_BASE_URL) return apiUpdate(vars);

      const result = mockTradeStore.update(vars.id, vars.input, vars.accountId);
      if (result.status === 'not-found') throw new Error('更新交易失敗：找不到這筆交易');
      return result.trade;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: journalKeys.all() });
      return invalidate();
    },
  });

  const remove = useMutation({
    // 離線時立刻讓畫面收到錯誤，避免連線恢復後才刪除已取消的項目。
    networkMode: 'always',
    mutationFn: async (id: string): Promise<DeleteTradeResult> => {
      if (API_BASE_URL) return apiDelete(id);
      // mock 模式：journalDeleted 由 mockTradeStore 依「這筆交易有沒有筆記」真的算出來
      // （鏡射後端語意），不是猜測值——見 mockTradeStore.remove 的註解。
      const { journalDeleted } = mockTradeStore.remove(id);
      return { journalDeleted };
    },
    onSuccess: (result) => {
      void invalidateTrades();
      // 連同筆記一起刪除時，所有筆記摘要與全文都須立即失效。
      if (result.journalDeleted) {
        queryClient.invalidateQueries({ queryKey: journalKeys.root });
        // 只在真的刪了日記時告知——交易從清單消失本身已是足夠的回饋，
        // 日記死掉才是使用者看不到、必須主動說的那件事。
        showToast(t('toast.journalDeleted'));
      } else {
        void queryClient.invalidateQueries({ queryKey: journalKeys.reminders });
      }
    },
    // 失敗由仍開著的交易確認窗顯示，讓使用者就地重試。
  });

  const importTrades = useMutation({
    // 離線時快速失敗，不能在預覽關閉或切換使用者後自動重送。
    networkMode: 'always',
    retry: false,
    mutationFn: async (vars: ImportVars): Promise<ImportResult> => {
      if (API_BASE_URL) return apiImport(vars);
      for (const input of vars.trades) mockTradeStore.create(input.destinationAccountId ?? vars.accountId, input);
      const catalogTags = [...new Set(vars.trades.flatMap((trade) => trade.tags)
        .map((tag) => tag.trim()).filter((tag) => tag && [...tag].length <= 64))].sort();
      return { imported: vars.trades.length, catalogTags, ...computeUnmatched(vars.trades) };
    },
    onSuccess: invalidate,
    onError: (err) => {
      // 保留原預覽，避免刷新查重後改變已選列。離開再進清單時一定重新讀取。
      if (isWriteConflict(err)) void invalidate();
      else if (writeUnconfirmed(err)) {
        void queryClient.invalidateQueries({ queryKey: ['trades'], refetchType: 'none' });
        void queryClient.invalidateQueries({ queryKey: journalKeys.reminders });
      }
    },
  });

  return { create, update, remove, importTrades };
}
