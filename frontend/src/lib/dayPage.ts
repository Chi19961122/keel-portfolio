import type { Trade } from '@/types/trade';
import type { JournalSummary } from './behavior';
import type { DailySummaryListItem } from './dailySummary';
import { dayStatsByDate, groupJournalFeedByDay, type DailyFeedItem, type DayStats, type TradeFeedItem } from './journalFeed';
import { parseISODate, toISODate } from './today';

/** 當日頁一天的完整檢視：績效、每日總結、各商品交易筆記、當日全部交易。 */
export interface DayView {
  /** 日期（ISO）。 */
  date: string;
  /** 星期（0=週日 … 6=週六）。 */
  weekday: number;
  /** 當日交易統計；無交易時 trades = 0。 */
  stats: DayStats;
  /** 當日每日總結；沒寫過為 null。 */
  daily: DailyFeedItem | null;
  /** 當日各（帳戶×商品）的單筆筆記卡。 */
  tradeItems: TradeFeedItem[];
  /** 當日全部交易（呼叫端已依 activeAccountIds 篩選 trades）。 */
  trades: Trade[];
}

/**
 * 組出某一天的完整檢視。
 *
 * 筆記部分重用 {@link groupJournalFeedByDay}（單日範圍），不另寫一套日期彙整——
 * 當日頁與 Journal feed 對「這天有哪些筆記」必須是同一個答案。
 * 但那個函式在「當日沒有任何筆記」時不產生分組，所以績效統計另用 {@link dayStatsByDate}
 * 取，確保「有交易、沒寫筆記」的日子仍有正確的績效列。
 */
export function buildDayView(params: {
  date: string;
  trades: Trade[];
  journals: JournalSummary[];
  dailies: DailySummaryListItem[];
}): DayView {
  const { date, trades, journals, dailies } = params;
  const group = groupJournalFeedByDay({
    trades,
    journals,
    dailies,
    filter: 'all',
    range: { from: date, to: date },
  })[0];
  return {
    date,
    weekday: parseISODate(date).getDay(),
    stats: dayStatsByDate(trades).get(date) ?? { trades: 0, winRate: 0, pnl: 0 },
    daily: group?.daily ?? null,
    tradeItems: group?.tradeItems ?? [],
    trades: trades.filter((tr) => tr.date === date),
  };
}

/** 前後 N 天的日期（ISO）；跨月、跨年由 Date 處理。 */
export function shiftISODate(iso: string, deltaDays: number): string {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + deltaDays);
  return toISODate(d);
}
