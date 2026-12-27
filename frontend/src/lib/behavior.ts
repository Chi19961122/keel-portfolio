import type { Trade } from '@/types/trade';
import type { MistakeItem } from './journal';

/** 交易筆記摘要（行為分析用；不含 notes）。一筆交易至多一篇，以 `tradeId` 對回交易。 */
export interface JournalSummary {
  /** 所屬交易 id（與 `Trade.id` 同為字串）；所有 join 一律以它為鍵。 */
  tradeId: string;
  /** 以下三欄由所屬交易導出（後端 `TradeJournalSummaryViewModel`）。 */
  accountId: string;
  symbol: string;
  /** 日記日期（ISO <c>yyyy-MM-dd</c>）。 */
  date: string;
  emotions: string[];
  mistakes: MistakeItem[];
  /** 筆記純文字摘要（≤140 字；無筆記時為 null）。供 Journal feed 摘要顯示。 */
  noteSnippet?: string | null;
  /** 有其他文字可供按需搜尋。 */
  noteTruncated?: boolean;
  /** 內嵌截圖數。舊版 API 未提供時視為 0。 */
  screenshotCount?: number;
}

/** 單一情緒標籤的績效統計。 */
export interface EmotionStat {
  emotion: string;
  /** 出現該情緒的日記篇數（= 樣本數）。 */
  count: number;
  /** 關聯交易損益合計。 */
  totalPnl: number;
  /** 平均每篇筆記的關聯交易損益。 */
  avgPnl: number;
}

/** 單一錯誤項（checked）的累積成本統計。 */
export interface MistakeCost {
  label: string;
  /** 勾選該錯誤的日記篇數（= 樣本數）。 */
  count: number;
  /** 關聯交易損益合計。 */
  totalPnl: number;
}

export interface Behavior {
  journalCount: number;
  emotionCount: number;
  mistakeCount: number;
  emotions: EmotionStat[];
  mistakes: MistakeCost[];
}

// 彙整前先轉成分，避免正負金額相抵時留下浮點誤差。
type Groups = Map<string, { count: number; cents: number }>;

function record(groups: Groups, labels: string[], pnl: number) {
  for (const label of new Set(labels)) {
    const agg = groups.get(label) ?? { count: 0, cents: 0 };
    agg.count += 1;
    agg.cents += Math.round(pnl * 100);
    groups.set(label, agg);
  }
}

export interface JournalAnalysis {
  behavior: Behavior;
  /** 由最早缺少的交易開始補寫。全部完成則可重讀最後一筆。 */
  journalTarget: Trade | null;
}

function earlier(a: Trade, b: Trade) {
  return a.date < b.date || (a.date === b.date && a.id < b.id);
}

export function buildBehavior(trades: Trade[], journals: JournalSummary[]): Behavior {
  return analyzeJournals(trades, journals).behavior;
}

/**
 * 由已選帳戶、期間內的交易編號關聯筆記。帳戶資料在編輯後可能短暫不一致，
 * 這種筆記等重新載入後再計入。樣本數按筆記計算，一篇可有多個標籤。
 */
export function analyzeJournals(trades: Trade[], journals: JournalSummary[]): JournalAnalysis {
  const pending = new Map(trades.map((tr) => [tr.id, tr]));
  let latest: Trade | null = null;
  const emotions: Groups = new Map();
  const mistakes: Groups = new Map();
  let journalCount = 0;
  let emotionCount = 0;
  let mistakeCount = 0;
  for (const journal of journals) {
    const trade = pending.get(journal.tradeId);
    if (!trade || trade.accountId !== journal.accountId) continue;
    pending.delete(trade.id);
    if (!latest || earlier(latest, trade)) latest = trade;
    journalCount += 1;
    const checked = journal.mistakes.filter((item) => item.checked).map((item) => item.label);
    if (journal.emotions.length) emotionCount += 1;
    if (checked.length) mistakeCount += 1;
    record(emotions, journal.emotions, trade.pnl);
    record(mistakes, checked, trade.pnl);
  }
  let next: Trade | null = null;
  for (const trade of pending.values()) {
    if (!next || earlier(trade, next)) next = trade;
  }
  const behavior: Behavior = {
    journalCount,
    emotionCount,
    mistakeCount,
    emotions: [...emotions].map(([emotion, agg]) => ({
      emotion, count: agg.count, totalPnl: agg.cents / 100, avgPnl: agg.cents / 100 / agg.count,
    })).sort((a, b) => b.count - a.count),
    mistakes: [...mistakes].map(([label, agg]) => ({
      label, count: agg.count, totalPnl: agg.cents / 100,
    })).sort((a, b) => a.totalPnl - b.totalPnl),
  };
  return { behavior, journalTarget: next ?? latest };
}

export function buildEmotionStats(trades: Trade[], journals: JournalSummary[]): EmotionStat[] {
  return buildBehavior(trades, journals).emotions;
}

export function buildMistakeCosts(trades: Trade[], journals: JournalSummary[]): MistakeCost[] {
  return buildBehavior(trades, journals).mistakes;
}
