import { addPnl, isWin } from './outcomes';
import type { Trade, TradeSide } from '@/types/trade';
import type { JournalSummary } from './behavior';
import type { DailySummaryListItem } from './dailySummary';
import { isLegacyPnl } from './metrics';
import { parseISODate } from './today';
import { isoInRange, type DateRange } from './dateRange';

/** Journal feed 篩選：全部 / 每日總結 / 交易筆記。 */
export type FeedFilter = 'all' | 'daily' | 'trade';

/** 每日總結 feed 卡片。 */
export interface DailyFeedItem {
  type: 'daily';
  screenshotCount?: number;
  /** 總結日期（ISO）。 */
  date: string;
  mood: string | null;
  snippet: string | null;
  /** 當日交易損益合計（呼叫端已依 activeAccountIds 篩選 trades）。 */
  pnl: number;
}

/** 交易筆記 feed 卡片（一則對應一筆交易的筆記，以 tradeId 對回交易）。 */
export interface TradeFeedItem {
  type: 'trade';
  /** 日記日期（ISO）。 */
  date: string;
  sym: string;
  side: TradeSide;
  snippet: string | null;
  /** 勾選的 mistake 標籤（紅字顯示）。 */
  mistakes: string[];
  emotions: string[];
  /** 代表交易的標籤。 */
  tags: string[];
  /** 內嵌截圖數（無則不顯示 ▣ 入口）。 */
  screenshotCount: number;
  /** 該筆交易的損益。 */
  pnl: number;
  /** 該筆交易（用於開啟該筆筆記編輯器）。 */
  trade: Trade;
}

export type FeedItem = DailyFeedItem | TradeFeedItem;

interface JournalSearch {
  strategyLabel?: (key: string) => string;
  query: string;
  tradeText?: Record<string, string>;
  dailyText?: Record<string, string>;
  moodLabel?: (mood: string) => string;
}

/** 以純文字比對，命中摘要以外的內容時保留前後文，切點避開代理對。 */
function matchingExcerpt(text: string | undefined, keyword: string): string | undefined {
  if (!text) return undefined;
  const index = text.toLowerCase().indexOf(keyword);
  if (index < 0) return undefined;
  if (text.length <= 140) return text;
  const room = Math.max(0, 138 - keyword.length);
  let start = Math.max(0, index - Math.min(38, Math.floor(room / 2)));
  let end = Math.min(text.length, start + 138);
  if (start > 0 && /[\uDC00-\uDFFF]/.test(text[start])) start++;
  if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
  return (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
}

function matchItem(item: FeedItem, search: JournalSearch, keyword: string): FeedItem | null {
  const text = item.type === 'daily' ? search.dailyText?.[item.date] : search.tradeText?.[item.trade.id];
  const excerpt = matchingExcerpt(text, keyword);
  if (excerpt) return { ...item, snippet: excerpt };
  const fields = item.type === 'daily'
    ? [item.mood, item.mood && search.moodLabel?.(item.mood)]
    : [item.sym, ...item.tags, ...item.tags.map(tag => search.strategyLabel?.(tag)), ...item.emotions, ...item.mistakes,
      ...item.emotions.map((emotion) => search.moodLabel?.(emotion))];
  return [item.snippet, ...fields].some((field) => field?.toLowerCase().includes(keyword)) ? item : null;
}

/** 取第一個勾選的 mistake 文字；無則回 null。 */
function firstCheckedMistake(journal: JournalSummary): string | null {
  const hit = journal.mistakes.find((m) => m.checked);
  return hit ? hit.label : null;
}

/**
 * 建構 Journal feed：每日總結卡與單筆日記卡混排，依日期新→舊；
 * 同日期時每日總結排在單筆日記之前（對齊設計稿 04 排序語意）。
 *
 * - 每日總結卡：mood + 筆記摘要 + 當日交易損益合計。
 * - 交易筆記卡：每篇筆記一張，L/S + 代號 + 摘要 + 該筆交易損益；以 tradeId 對回交易。
 *   僅列出有對應交易的筆記（交易不在 `trades` 內——例如該帳戶未勾選——無法計算損益/開啟編輯器，略過）。
 */
export function buildJournalFeed(params: {
  trades: Trade[];
  journals: JournalSummary[];
  dailies: DailySummaryListItem[];
  filter: FeedFilter;
}): FeedItem[] {
  const { trades, journals, dailies, filter } = params;

  const tradeById = new Map(trades.map((tr) => [tr.id, tr]));

  // 當日損益合計（每日總結卡用）。
  const pnlByDate = new Map<string, number>();
  for (const tr of trades) {
    pnlByDate.set(tr.date, addPnl(pnlByDate.get(tr.date) ?? 0, tr.pnl));
  }

  const dailyItems: DailyFeedItem[] = dailies.map((d) => ({
    type: 'daily',
    date: d.entryDate,
    mood: d.mood,
    snippet: d.noteSnippet,
    screenshotCount: d.screenshotCount,
    pnl: pnlByDate.get(d.entryDate) ?? 0,
  }));

  const tradeItems: TradeFeedItem[] = [];
  for (const j of journals) {
    const tr = tradeById.get(j.tradeId);
    if (!tr) continue; // 對不到交易的筆記略過
    tradeItems.push({
      type: 'trade',
      date: tr.date,
      sym: tr.sym,
      side: tr.side,
      // 帳簿時間軸版面：mistakes 以紅 chip 另列，內文讓給筆記文字（無筆記時退回 mistake）。
      snippet: j.noteSnippet ?? firstCheckedMistake(j) ?? null,
      emotions: j.emotions,
      mistakes: j.mistakes.filter((m) => m.checked).map((m) => m.label),
      tags: tr.tags,
      screenshotCount: j.screenshotCount ?? 0,
      pnl: tr.pnl,
      trade: tr,
    });
  }

  const feed: FeedItem[] =
    filter === 'daily' ? dailyItems : filter === 'trade' ? tradeItems : [...dailyItems, ...tradeItems];

  // 日期新→舊；同日每日總結優先。sort 為穩定排序，同型別維持輸入順序。
  return feed
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      if (a.item.date !== b.item.date) return a.item.date < b.item.date ? 1 : -1;
      if (a.item.type !== b.item.type) return a.item.type === 'daily' ? -1 : 1;
      return a.idx - b.idx;
    })
    .map((x) => x.item);
}

/** 單日交易統計（來自「該日全部交易」，非只有筆記的交易）。 */
export interface DayStats {
  /** 當日交易筆數。 */
  trades: number;
  /** 勝率（0–100 整數；無交易時為 0）。 */
  winRate: number;
  /** 當日損益合計。 */
  pnl: number;
}

/** 按日分組的 Journal feed（帳簿時間軸版面用）。 */
export interface JournalDayGroup {
  /** 分組日期（ISO）。 */
  date: string;
  /** 星期（0=週日 … 6=週六）。 */
  weekday: number;
  /** 當日交易統計（該日全部交易）。 */
  stats: DayStats;
  /** 當日每日總結（篩選後可能為 null）。 */
  daily: DailyFeedItem | null;
  /** 當日交易筆記（篩選後、依輸入順序）。 */
  tradeItems: TradeFeedItem[];
}

/** 依日期彙整當日全部交易的統計（筆數 / 勝率 / 損益）。 */
export function dayStatsByDate(trades: Trade[]): Map<string, DayStats> {
  const acc = new Map<string, { trades: number; wins: number; pnl: number }>();
  for (const tr of trades) {
    const a = acc.get(tr.date) ?? { trades: 0, wins: 0, pnl: 0 };
    a.trades += 1;
    if (isWin(tr)) a.wins += 1;
    a.pnl = addPnl(a.pnl, tr.pnl);
    acc.set(tr.date, a);
  }
  const out = new Map<string, DayStats>();
  for (const [date, a] of acc) {
    out.set(date, {
      trades: a.trades,
      winRate: a.trades > 0 ? Math.round((a.wins / a.trades) * 100) : 0,
      pnl: a.pnl,
    });
  }
  return out;
}

/**
 * 將 Journal feed 按日分組（新→舊）。每組含當日交易統計（來自該日全部交易，
 * 不只有筆記的交易）、當日每日總結與單筆日記。
 *
 * - 型別篩選（daily / trade）沿用 {@link buildJournalFeed}：整組被篩空則不產生該日分組（隱藏）。
 * - 日期範圍篩選（{@link DateRange}）：組日期落在範圍外者整組隱藏；未給範圍或空範圍＝不過濾。
 *   迷你月曆與左欄月統計不走此路徑（各自建構），故不受範圍影響。
 * - 當日有日記但無交易時 stats.trades = 0（呼叫端據此隱藏統計列）。
 */
export function groupJournalFeedByDay(params: {
  trades: Trade[];
  journals: JournalSummary[];
  dailies: DailySummaryListItem[];
  filter: FeedFilter;
  /** 日期範圍（選填）；範圍外的分組整組隱藏。省略或空範圍代表全部（不過濾）。 */
  range?: DateRange;
  search?: JournalSearch;
}): JournalDayGroup[] {
  const items = buildJournalFeed(params); // 已篩選並排序（新→舊、同日 daily 優先）
  const stats = dayStatsByDate(params.trades);
  const range = params.range;

  const groups: JournalDayGroup[] = [];
  const byDate = new Map<string, JournalDayGroup>();
  const keyword = params.search?.query.trim().replace(/\s+/g, ' ').toLowerCase();
  for (const source of items) {
    // 組日期在範圍外：整組隱藏（同組所有項目日期相同，逐項過濾等同過濾整組）。
    if (range && !isoInRange(source.date, range)) continue;
    const item = keyword && params.search ? matchItem(source, params.search, keyword) : source;
    if (!item) continue;
    let group = byDate.get(item.date);
    if (!group) {
      group = {
        date: item.date,
        weekday: parseISODate(item.date).getDay(),
        stats: stats.get(item.date) ?? { trades: 0, winRate: 0, pnl: 0 },
        daily: null,
        tradeItems: [],
      };
      byDate.set(item.date, group);
      groups.push(group); // items 已排序，groups 自然維持新→舊
    }
    if (item.type === 'daily') group.daily = item;
    else group.tradeItems.push(item);
  }
  return groups;
}

type JournalPageDay = JournalDayGroup & { continued?: boolean };
interface JournalBatch {
  start: number;
  end: number;
  days: JournalPageDay[];
}

const ENTRIES_PER_PAGE = 25;

/** 以整日為單位分頁。僅單日就超過上限時才拆分，後續頁保留整日統計、不重複總結。 */
export function paginateJournal(groups: JournalDayGroup[]) {
  const pages: JournalBatch[] = [];
  const firstPage = new Map<string, number>();
  let total = 0;
  for (const group of groups) {
    const daily = group.daily ? 1 : 0;
    const size = daily + group.tradeItems.length;
    for (let offset = 0; offset < size; offset += ENTRIES_PER_PAGE) {
      const count = Math.min(size - offset, ENTRIES_PER_PAGE);
      let page = pages.at(-1);
      if (!page || page.end - page.start + count > ENTRIES_PER_PAGE) {
        page = { start: total, end: total, days: [] };
        pages.push(page);
      }
      if (!offset) firstPage.set(group.date, pages.length - 1);
      page.days.push(size <= ENTRIES_PER_PAGE ? group : {
        ...group,
        continued: offset > 0,
        daily: offset ? null : group.daily,
        tradeItems: group.tradeItems.slice(Math.max(0, offset - daily), offset + count - daily),
      });
      total += count;
      page.end = total;
    }
  }
  return { pages, firstPage, total };
}

/** 迷你月曆中「有日記的日子」。 */
export interface JournalCalendarDay {
  /** 日期（ISO）。 */
  date: string;
  /** 月中日（1–31）。 */
  day: number;
  /** 當日損益合計（該日全部交易；無交易時為 0）。 */
  pnl: number;
  /** 獲利日為 true、虧損日為 false，沒有損益時為 null。 */
  positive: boolean | null;
}

/** 指定月份的迷你月曆資料。 */
export interface JournalCalendarMonth {
  year: number;
  /** 月份（0-based）。 */
  month: number;
  /** 本月有日記的日子（依日序）。 */
  days: JournalCalendarDay[];
  /** 當月每日總結及已選帳戶的逐筆筆記總篇數。同一天可有多篇。 */
  entryCount: number;
  /** 本月有日記日子的損益。 */
  netPnl: number;
  hasLegacyPnl: boolean;
}

/**
 * 建構指定月份的迷你月曆資料：「有日記的日子」＋當日盈虧正負，及本月統計。
 *
 * - 「有日記」＝有每日總結，或有對應交易的交易筆記（對不到交易者無法定位、排除）。
 * - 與 feed 的型別篩選無關（月曆恆顯示全部日記日）；只受月份參數限制。
 */
export function buildJournalCalendar(params: {
  trades: Trade[];
  journals: JournalSummary[];
  dailies: DailySummaryListItem[];
  year: number;
  month: number;
}): JournalCalendarMonth {
  const { trades, journals, dailies, year, month } = params;

  const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
  const pnlByDate = new Map<string, number>();
  const dateByTrade = new Map<string, string>();
  for (const tr of trades) {
    if (!tr.date.startsWith(prefix)) continue;
    dateByTrade.set(tr.id, tr.date);
    pnlByDate.set(tr.date, addPnl(pnlByDate.get(tr.date) ?? 0, tr.pnl));
  }

  // 篇數和天數分開，當日損益含未寫筆記的交易，且不因同日有多篇而重複計入。
  let entryCount = 0;
  const journaledDates = new Set<string>();
  for (const daily of dailies) {
    if (!daily.entryDate.startsWith(prefix)) continue;
    journaledDates.add(daily.entryDate);
    entryCount++;
  }
  for (const journal of journals) {
    const date = dateByTrade.get(journal.tradeId);
    if (!date) continue;
    journaledDates.add(date);
    entryCount++;
  }

  const days: JournalCalendarDay[] = [];
  let netPnl = 0;
  for (const date of journaledDates) {
    const pnl = pnlByDate.get(date) ?? 0;
    netPnl = addPnl(netPnl, pnl);
    days.push({ date, day: Number(date.slice(8, 10)), pnl, positive: pnl === 0 ? null : pnl > 0 });
  }
  days.sort((a, b) => a.day - b.day);

  const hasLegacyPnl = trades.some((trade) =>
    trade.date.startsWith(prefix) && journaledDates.has(trade.date) && isLegacyPnl(trade));
  return { year, month, days, entryCount, netPnl, hasLegacyPnl };
}
