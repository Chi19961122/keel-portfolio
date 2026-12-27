import type { Trade } from '@/types/trade';
import { PORTFOLIO } from './apiConfig';
import { today } from './today';

export function latestTradeDate(trades: Pick<Trade, 'date'>[], asOf: string): string {
  return trades.reduce((latest, { date }) => date <= asOf && date > latest ? date : latest, '');
}

/** 只決定本月的初始日期。手動選擇（包含空白日）永遠優先，不自動跳到其他月份。 */
export function currentReviewDate(asOf: string, latest: string, selected?: string | null): string {
  return selected ?? (PORTFOLIO && latest.startsWith(asOf.slice(0, 7)) ? latest : asOf);
}

/**
 * 月曆預設月份：回傳「最近一筆交易所在月份」相對本月的 offset（0 = 本月，-4 = 四個月前）。
 * 沒有交易、或本月就有交易時回 0。時間經 lib/today（測試可注入）。
 */
export function latestTradeMonthOffset(trades: Pick<Trade, 'date'>[]): number {
  if (trades.length === 0) return 0;
  const now = today();
  const nowKey = now.getFullYear() * 12 + now.getMonth();
  let latestKey = -Infinity;
  for (const tr of trades) {
    const [y, m] = tr.date.split('-').map(Number);
    const key = y * 12 + (m - 1);
    if (key === nowKey) return 0;
    if (key > latestKey) latestKey = key;
  }
  return latestKey - nowKey;
}
