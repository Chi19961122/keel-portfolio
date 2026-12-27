import type { Trade } from '@/types/trade';
import { computeR } from './tradeForm';

/** 可排序的欄位。 */
export type TradeSortKey = 'date' | 'sym' | 'entry' | 'exit' | 'qty' | 'pnl' | 'r';

/** 排序狀態：欄位 + 方向。 */
export interface TradeSort {
  key: TradeSortKey;
  dir: 'asc' | 'desc';
}

/** 點擊欄位標題時的下一個排序狀態：新欄位 → 遞增；同欄位 → 遞增↔遞減。 */
export function nextSort(current: TradeSort | null, key: TradeSortKey): TradeSort {
  if (current?.key !== key) return { key, dir: 'asc' };
  return { key, dir: current.dir === 'asc' ? 'desc' : 'asc' };
}

/**
 * 依排序狀態回傳新陣列（null 時保留原順序）。
 *
 * `averageLoss`：依「R」排序時需要——R 已不是 Trade 的欄位（2026-07 改版：
 * R = pnl ÷ 使用者全部歷史平均虧損，見 `tradeForm.computeR`），排序當下現算。
 * `averageLoss` 為 `null` 時（使用者尚無虧損交易）所有交易的 R 皆算不出來，
 * 此時退回 0 只是為了讓比較函式有值可比（結果都相等、順序不具意義），不是編造 R 值本身。
 */
export function sortTrades(trades: Trade[], sort: TradeSort | null, averageLoss: number | null = null): Trade[] {
  if (!sort) return trades;
  const factor = sort.dir === 'asc' ? 1 : -1;
  return [...trades].sort((a, b) => {
    if (sort.key === 'r') {
      const ra = computeR(a.pnl, averageLoss) ?? 0;
      const rb = computeR(b.pnl, averageLoss) ?? 0;
      return (ra - rb) * factor;
    }
    const key = sort.key;
    const va = a[key];
    const vb = b[key];
    if (typeof va === 'string' && typeof vb === 'string') {
      return va.localeCompare(vb) * factor;
    }
    return ((va as number) - (vb as number)) * factor;
  });
}

/** 商品代碼精確比對，關鍵字仍可模糊查商品或標籤，兩者同時設定時取交集。 */
export function searchTrades(trades: Trade[], query: string, exactSymbol = '', label?: (key: string) => string): Trade[] {
  const q = query.trim().toLowerCase();
  const symbol = exactSymbol.trim().toUpperCase();
  if (!q && !symbol) return trades;
  return trades.filter((tr) => {
    if (symbol && tr.sym.trim().toUpperCase() !== symbol) return false;
    return !q || tr.sym.toLowerCase().includes(q) || tr.tags.some((tag) => tag.toLowerCase().includes(q) || label?.(tag).toLowerCase().includes(q));
  });
}
