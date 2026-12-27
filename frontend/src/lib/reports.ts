import type { Trade, TradeTimeField } from '@/types/trade';
import { addPnl, isWin, summarizeOutcomes } from './outcomes';
import { fmtMoney } from './format';
import { currentYear, parseISODate } from './today';
import { tradeElapsedMs } from './tradeTime';
import { computeR, R_EDGES } from './tradeForm';

/* ------------------------------------------------------------------ */
/* Win Rate by Weekday（真實：由交易日期推導星期）                      */
/* ------------------------------------------------------------------ */

export interface WeekdayWinRate {
  weekday: number; // 0 = Sun
  winRate: number; // 0–100
  count: number;
}

export function buildWeekdayWinRate(trades: Trade[]): WeekdayWinRate[] {
  const wins = Array<number>(7).fill(0);
  const total = Array<number>(7).fill(0);
  for (const tr of trades) {
    const weekday = parseISODate(tr.date).getDay();
    total[weekday] += 1;
    if (isWin(tr)) wins[weekday] += 1;
  }
  return Array.from({ length: 7 }, (_, i) => ({
    weekday: i,
    winRate: total[i] ? (wins[i] / total[i]) * 100 : 0,
    count: total[i],
  }));
}

/* ------------------------------------------------------------------ */
/* 各商品損益：保留明細供檢視，顯示筆數由畫面控制。                     */
/* ------------------------------------------------------------------ */

export interface TradeGroup {
  pnl: number;
  trades: Trade[];
}

export interface SymbolPnl extends TradeGroup {
  sym: string;
}

function appendTrade(group: TradeGroup, trade: Trade) {
  group.trades.push(trade);
  group.pnl = addPnl(group.pnl, trade.pnl);
}

export function buildSymbolPnl(trades: Trade[]): SymbolPnl[] {
  const symbols = new Map<string, SymbolPnl>();
  for (const trade of trades) {
    const group = symbols.get(trade.sym) ?? { sym: trade.sym, pnl: 0, trades: [] };
    appendTrade(group, trade);
    symbols.set(trade.sym, group);
  }
  return [...symbols.values()].sort(
    (a, b) => Math.abs(b.pnl) - Math.abs(a.pnl) || a.sym.localeCompare(b.sym, 'en'),
  );
}

/* ------------------------------------------------------------------ */
/* R-Multiple Distribution（真實：R 值分桶）                            */
/* ------------------------------------------------------------------ */

export interface RBucket extends TradeGroup {
  label: string;
}

/**
 * R 值分佈（2026-07 改版：R = pnl ÷ 使用者全部歷史平均虧損，見 `tradeForm.computeR`）。
 *
 * `averageLoss` 為 `null`（使用者尚無虧損交易）時，每筆交易的 R 都算不出來——
 * 這裡選擇**排除**這些交易而非塞進某一桶，讓圖表誠實地顯示「沒有可分佈的資料」，
 * 不是靜默把一批算不出來的交易堆進某個看似有意義的桶。
 */
export function buildRDistribution(trades: Trade[], averageLoss: number | null): RBucket[] {
  // 先以未捨入的比值分組，各區間含下界、不含上界。
  const edges = R_EDGES.map((n) => String(n).replace('-', '−'));
  const buckets: RBucket[] = Array.from({ length: edges.length + 1 }, (_, i) => {
    const label = i === 0
      ? `R < ${edges[0]}`
      : i === edges.length
        ? `R ≥ ${edges[i - 1]}`
        : `${edges[i - 1]} ≤ R < ${edges[i]}`;
    return { label, pnl: 0, trades: [] };
  });
  for (const tr of trades) {
    const r = computeR(tr.pnl, averageLoss);
    if (r == null) continue;
    const idx = R_EDGES.findIndex((edge) => r < edge);
    appendTrade(buckets[idx === -1 ? R_EDGES.length : idx], tr);
  }
  return buckets;
}

/* ------------------------------------------------------------------ */
/* Holding Time Distribution（真實）                                    */
/* ------------------------------------------------------------------ */

/** 補登入口與統計使用同一個判準。沿用清單順序，只提議目前帳戶的第一筆。 */
export interface TimeSample {
  sampleCount: number;
  totalCount: number;
  missing: { trade: Trade; field: TradeTimeField } | null;
}

export interface HoldingDistribution extends TimeSample {
  buckets: { label: string; count: number }[];
  avgText: string;
}

/**
 * 持倉時間分布：只統計同時有 openedAt／closedAt 的交易，直接由時間戳差推導持倉分鐘數；
 * 無時間戳的交易明確排除。
 *
 * 刻意不信任 `trade.holdingMinutes` 是否非 null 當作「有時間戳」的替身判準——示範資料
 * （prop firm seed）只有 holdingMinutes（維持展示用途，使用者已裁定不清）卻完全沒有
 * 時間戳，若拿它當母體會讓本卡片顯示看似合理的分布/平均，跟同頁誠實顯示「樣本 0」的
 * 進場時段分析自相矛盾。統計來源要跟它宣稱的東西（時間戳）一致。
 */
export function buildHoldingDistribution(trades: Trade[], lang: 'en' | 'zh'): HoldingDistribution {
  // 沿用五區間，左閉右開，避免 14:59.999 被先捨入或 10 小時被標成隔日。
  const labels = lang === 'en'
    ? ['<15m', '15–60m', '1–4h', '4–8h', '≥8h']
    : ['<15分', '15–60分', '1–4時', '4–8時', '≥8時'];
  const thresholds = [15, 60, 240, 480, Infinity];
  const buckets = labels.map((label) => ({ label, count: 0 }));
  let sampleCount = 0;
  let totalMs = 0;
  let missing: TimeSample['missing'] = null;
  for (const trade of trades) {
    const { openedAt, closedAt } = trade;
    const ms = openedAt && closedAt ? tradeElapsedMs(openedAt, closedAt) : NaN;
    if (!Number.isFinite(ms) || ms < 0) {
      missing ??= { trade, field: openedAt && Number.isFinite(Date.parse(openedAt)) ? 'exitTime' : 'entryTime' };
      continue;
    }
    buckets[thresholds.findIndex((max) => ms < max * 60_000)].count += 1;
    totalMs += ms;
    sampleCount += 1;
  }
  const avgMin = sampleCount ? totalMs / (sampleCount * 60_000) : 0;
  const avgText = avgMin >= 60
    ? (avgMin / 60).toFixed(1) + (lang === 'en' ? 'h' : '時')
    : (avgMin > 0 && avgMin < 1 ? '<1' : Math.round(avgMin)) + (lang === 'en' ? 'm' : '分');
  return {
    buckets,
    avgText,
    missing,
    sampleCount,
    totalCount: trades.length,
  };
}

/* ------------------------------------------------------------------ */
/* 每月績效（跨年時標示年份，避免兩個同名月份）                   */
/* ------------------------------------------------------------------ */

export interface MonthlyPerf {
  month: string;
  count: number;
  label: string;
  pnl: number;
}

const MONTHS_EN_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 每月績效：依交易的真實年月分組（僅呈現有資料的月份），由舊到新排序。 */
export function buildMonthlyPerformance(trades: Trade[], lang: 'en' | 'zh', year = currentYear()): MonthlyPerf[] {
  const byMonth = new Map<string, { pnl: number; count: number }>();
  for (const tr of trades) {
    const key = tr.date.slice(0, 7);
    const entry = byMonth.get(key) ?? { pnl: 0, count: 0 };
    entry.pnl = addPnl(entry.pnl, tr.pnl);
    entry.count++;
    byMonth.set(key, entry);
  }
  const showYear = [...byMonth.keys()].some((key) => Number(key.slice(0, 4)) !== year);
  return [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, { pnl, count }]) => {
      const monthIdx = Number(key.slice(5, 7)) - 1;
      const label = lang === 'en' ? MONTHS_EN_SHORT[monthIdx] : `${monthIdx + 1}月`;
      return { month: key, label: showYear ? key : label, pnl, count };
    });
}

/* ------------------------------------------------------------------ */
/* Entry Hour Analysis（真實：只統計有 openedAt 時間戳的交易）          */
/* ------------------------------------------------------------------ */

export interface HourlyBucket {
  hour: number; // 0–23（本地時間）
  count: number;
  winRate: number; // 0–100
  pnl: number;
}

export interface HourlyStats extends TimeSample {
  /** 只含有交易的時段，依小時排序。 */
  buckets: HourlyBucket[];
}

/** 進場時段分析：依 openedAt 的小時分桶統計筆數/勝率/損益；無時間戳的交易明確排除。 */
export function buildHourlyStats(trades: Trade[]): HourlyStats {
  let sampleCount = 0;
  const byHour = new Map<number, { count: number; wins: number; pnl: number }>();
  let missing: TimeSample['missing'] = null;
  for (const tr of trades) {
    const hour = tr.openedAt ? new Date(tr.openedAt).getHours() : NaN;
    if (!Number.isFinite(hour)) {
      missing ??= { trade: tr, field: 'entryTime' };
      continue;
    }
    sampleCount += 1;
    const agg = byHour.get(hour) ?? { count: 0, wins: 0, pnl: 0 };
    agg.count += 1;
    if (isWin(tr)) agg.wins += 1;
    agg.pnl = addPnl(agg.pnl, tr.pnl);
    byHour.set(hour, agg);
  }
  const buckets = [...byHour.entries()]
    .sort(([a], [b]) => a - b)
    .map(([hour, agg]) => ({
      hour,
      count: agg.count,
      winRate: Math.round((agg.wins / agg.count) * 100),
      pnl: agg.pnl,
    }));
  return { buckets, missing, sampleCount, totalCount: trades.length };
}

/* ------------------------------------------------------------------ */
/* Strategy Tag Performance（真實：依標籤分組）                         */
/* ------------------------------------------------------------------ */

export interface StrategyStat {
  tag: string;
  count: number;
  winRate: number;
  avgPnl: number;
  avgPnlText: string;
}

export function buildStrategyStats(trades: Trade[]): StrategyStat[] {
  const groups = new Map<string, Trade[]>();
  for (const tr of trades) {
    for (const tag of new Set(tr.tags)) {
      const list = groups.get(tag) ?? [];
      list.push(tr);
      groups.set(tag, list);
    }
  }
  return [...groups.entries()]
    .map(([tag, list]) => {
      const { winRate, expectancy: avgPnl } = summarizeOutcomes(list);
      return {
        tag,
        count: list.length,
        winRate: Math.round(winRate),
        avgPnl,
        avgPnlText: fmtMoney(avgPnl),
      };
    })
    .sort((a, b) => b.count - a.count);
}
