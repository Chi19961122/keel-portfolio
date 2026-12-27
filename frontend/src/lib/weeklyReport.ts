import type { Trade } from '@/types/trade';
import { analyzeJournals, type JournalAnalysis, type JournalSummary } from './behavior';
import { isoInRange, type DateRange } from './dateRange';
import { addPnl, summarizeOutcomes } from './outcomes';
import { isLegacyPnl } from './metrics';
import { fmtMoney } from './format';
import { parseISODate, todayISO, toISODate } from './today';

/** 取週區間（週一～週日）。offset 0 = 本週、-1 = 上週。 */
export function weekRange(offset: number, asOf = todayISO()): DateRange {
  const now = parseISODate(asOf);
  const dow = (now.getDay() + 6) % 7; // Mon = 0
  const monday = new Date(now);
  monday.setDate(now.getDate() - dow + offset * 7);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { from: toISODate(monday), to: toISODate(sunday) };
}

/** 週報中的七個交易日。空白日仍可書寫，持平的 0 才有交易筆數。 */
export function buildReviewDays(trades: Trade[], monday: string) {
  const cursor = parseISODate(monday);
  const days = Array.from({ length: 7 }, () => {
    const date = toISODate(cursor);
    cursor.setDate(cursor.getDate() + 1);
    return { date, count: 0, amount: null as number | null };
  });
  const byDate = new Map(days.map((day) => [day.date, day]));
  for (const trade of trades) {
    const day = byDate.get(trade.date);
    if (!day) continue;
    day.count += 1;
    day.amount = addPnl(day.amount ?? 0, trade.pnl);
  }
  return days;
}

/** 純日期按 UTC 算天數，避免當地跨夏令時間造成前後週偏一小時。 */
export function weekOffsetForDate(date: string, asOf = todayISO()): number {
  return Math.floor((Date.parse(date) - Date.parse(weekRange(0, asOf).from)) / (7 * 86_400_000));
}

/** 只考慮選取帳戶今天以前（含當日）的交易。 */
export function latestWeekOffset(trades: Trade[], end = todayISO()): number | null {
  const latest = trades.reduce((d, tr) => tr.date <= end && tr.date > d ? tr.date : d, '');
  if (!latest) return null;
  return weekOffsetForDate(latest, end);
}

/** 週報彙整結果。 */
export interface WeeklyReport extends JournalAnalysis {
  range: DateRange;
  tradesCount: number;
  accountIds: string[];
  breakEvenCount: number;
  netPnl: number;
  hasLegacyPnl: boolean;
  /** 勝率 0–100；無交易時為 0。 */
  winRate: number;
  bestTrade: Trade | null;
  worstTrade: Trade | null;
  /** 該週日記勾選的錯誤 recap（依次數排序）。 */
  mistakes: { label: string; count: number }[];
  /** 該週日記的情緒分佈（依次數排序）。 */
  emotions: { emotion: string; count: number }[];
}

/** 彙整指定週的交易/日記為週報。 */
export function buildWeeklyReport(
  trades: Trade[],
  journals: JournalSummary[],
  range: DateRange,
): WeeklyReport {
  const weekTrades = trades.filter((tr) => isoInRange(tr.date, range));
  const { breakEvenCount, netPnl, winRate } = summarizeOutcomes(weekTrades);

  let bestTrade: Trade | null = null;
  let worstTrade: Trade | null = null;
  for (const tr of weekTrades) {
    if (bestTrade === null || tr.pnl > bestTrade.pnl) bestTrade = tr;
    if (worstTrade === null || tr.pnl < worstTrade.pnl) worstTrade = tr;
  }

  const { behavior, journalTarget } = analyzeJournals(weekTrades, journals);
  return {
    range,
    tradesCount: weekTrades.length,
    accountIds: [...new Set(weekTrades.map((trade) => trade.accountId))],
    breakEvenCount,
    behavior,
    journalTarget,
    // 保留原值：兩個消費端（Reports 卡片、Markdown 匯出）都經 fmtMoney，由顯示層捨入一次。
    // 原本是 Math.round，對負數往 +∞，與顯示層的「遠離 0」不一致——目前的種子資料剛好
    // 都不是 .5 所以看不出來，但那是巧合不是保證。
    netPnl,
    hasLegacyPnl: weekTrades.some(isLegacyPnl),
    winRate: Math.round(winRate),
    bestTrade,
    worstTrade,
    mistakes: behavior.mistakes.map(({ label, count }) => ({ label, count })).sort((a, b) => b.count - a.count),
    emotions: behavior.emotions.map(({ emotion, count }) => ({ emotion, count })),
  };
}

/** 週報 → Markdown（供一鍵複製到筆記工具）。 */
export function weeklyReportMarkdown(report: WeeklyReport, lang: 'en' | 'zh'): string {
  const zh = lang === 'zh';
  const pnlLabel = report.hasLegacyPnl ? (zh ? '帳載損益' : 'Recorded P&L') : (zh ? '淨損益' : 'Net P&L');
  const lines: string[] = [];
  lines.push(`# ${zh ? '週回顧' : 'Weekly Review'} ${report.range.from} – ${report.range.to}`);
  lines.push('');
  lines.push(
    `- ${zh ? '交易' : 'Trades'}: ${report.tradesCount} | ${pnlLabel}: ${fmtMoney(report.netPnl, 2)} | ${zh ? '勝率' : 'Win rate'}: ${report.winRate}%`,
  );
  if (report.breakEvenCount) lines.push(`- ${zh ? '持平' : 'Breakeven'}: ${report.breakEvenCount}`);
  lines.push(`- ${zh ? '交易筆記' : 'Trade journals'}: ${report.behavior.journalCount} / ${report.tradesCount}`);
  if (report.bestTrade) {
    lines.push(`- ${zh ? '最佳交易' : 'Best trade'}: ${report.bestTrade.sym} ${fmtMoney(report.bestTrade.pnl, 2)} (${report.bestTrade.date})`);
  }
  if (report.tradesCount > 1 && report.worstTrade) {
    lines.push(`- ${zh ? '最差交易' : 'Worst trade'}: ${report.worstTrade.sym} ${fmtMoney(report.worstTrade.pnl, 2)} (${report.worstTrade.date})`);
  }
  if (report.mistakes.length) {
    lines.push(`- ${zh ? '錯誤回顧' : 'Mistakes'}: ${report.mistakes.map((m) => `${m.label} ×${m.count}`).join(', ')}`);
  }
  if (report.emotions.length) {
    lines.push(`- ${zh ? '情緒分佈' : 'Emotions'}: ${report.emotions.map((e) => `${e.emotion} ×${e.count}`).join(', ')}`);
  }
  return lines.join('\n');
}
