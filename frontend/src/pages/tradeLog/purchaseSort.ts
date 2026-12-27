import { etfSummary } from '@/lib/etf';
import { sortTrades, type TradeSort, type TradeSortKey } from '@/lib/tradeSort';
import type { Trade } from '@/types/trade';

export type ListKey = TradeSortKey | 'cost' | 'returnPct';
export interface ListSort { key: ListKey; dir: TradeSort['dir'] }

export function sortRecords(rows: Trade[], sort: ListSort | null, averageLoss: number | null) {
  if (!sort) return rows;
  const { key, dir } = sort;
  if (key !== 'cost' && key !== 'returnPct') return sortTrades(rows, { key, dir }, averageLoss);
  const order = dir === 'asc' ? 1 : -1;
  return rows.map(trade => ({ trade, value: etfSummary([trade])[key] ?? 0 }))
    .sort((a, b) => (a.value - b.value) * order)
    .map(({ trade }) => trade);
}

export function purchaseLabels(zh: boolean) {
  return zh
    ? { date: '買進日', sym: 'ETF', qty: '股數', entry: '買價', exit: '參考價', cost: '投入成本', pnl: '未實現損益', returnPct: '報酬率' }
    : { date: 'Date', sym: 'ETF', qty: 'Shares', entry: 'Buy price', exit: 'Reference', cost: 'Cost', pnl: 'Unrealized', returnPct: 'Return' };
}
