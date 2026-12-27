import type { Account, Trade } from '@/types/trade';
import { addPnl, isWin, summarizeOutcomes } from './outcomes';
import { tradeInstant } from './tradeTime';
import { fmtMoneyExact } from './format';
import { parseISODate, toISODate, today, todayISO } from './today';

/** Dashboard 用的核心 KPI 集合。 */
export interface Kpis extends ReturnType<typeof summarizeOutcomes> {
  /** 曲線、回撤與連勝敗共用這次排序，同一時間的交易也能逐筆對照。 */
  orderedTrades: Trade[];
  /** 順序涉及缺少平倉時間或同時刻交易的估算。 */
  orderEstimated: boolean;
  /** 費用是否已計入無法判定的歷史交易筆數。 */
  legacyPnlCount: number;
  maxDrawdown: number;
  drawdown: DrawdownDetails | null;
  balance: number;
  /** 一致性：有獲利的交易日佔比（0–100）。 */
  consistency: number;
  /** 恢復力：總獲利對最大回撤的覆蓋程度（0–100）。 */
  recovery: number;
  /** 目前連勝（正）或連敗（負）筆數；0 代表無交易或最後一筆持平。 */
  currentStreak: number;
  /** 最長連勝筆數。 */
  maxWinStreak: number;
  /** 最長連敗筆數。 */
  maxLossStreak: number;
  /** 最佳交易日（依日聚合損益；無交易時為 null）。 */
  bestDay: { date: string; pnl: number } | null;
  /** 最差交易日（依日聚合損益；無交易時為 null）。 */
  worstDay: { date: string; pnl: number } | null;
}

/** 月曲線跟隨月曆交易日。保留沒有交易的日期供選日，補格不納入時間軸。 */
export function monthCurve({ cells, summary }: Pick<ReturnType<typeof buildCalendar>, 'cells' | 'summary'>) {
  let value = 0;
  const points: { day: number; value: number }[] = [];
  for (const cell of cells) {
    if (!cell.day) continue;
    value = addPnl(value, cell.pnl ?? 0);
    points.push({ day: cell.day, value });
  }
  const { wins, tradesCount } = summary;
  return { points, winRate: tradesCount ? wins / tradesCount * 100 : null };
}

/** 舊帳載值沒有可靠的扣費來源，只有確認來源的交易才能稱作淨額。 */
export function isLegacyPnl(trade: Pick<Trade, 'pnlSource'>): boolean {
  return trade.pnlSource == null || trade.pnlSource === 'legacy';
}

const idOrder = new Intl.Collator('en', { numeric: true });

/**
 * 所有路徑共用同一條時間序。先以實際平倉瞬間排序，跨日、時區偏移與微秒都納入。
 * 缺時間時放在交易日 UTC 日末，避免排序依瀏覽器時區改變。平手用持久化 ID。
 */
function tradeTimeline(input: Trade[]) {
  let estimated = false;
  const entries = input.map((trade) => {
    const instant = trade.closedAt && tradeInstant(trade.closedAt);
    if (instant && Number.isFinite(instant.time)) return { trade, ...instant };
    estimated = true;
    return { trade, time: Date.parse(trade.date + 'T23:59:59.999Z'), micros: 999 };
  });
  entries.sort((a, b) => a.time - b.time || a.micros - b.micros
    || idOrder.compare(a.trade.id, b.trade.id) || idOrder.compare(a.trade.accountId, b.trade.accountId));
  const ordered = entries.map(({ trade, time, micros }, index) => {
    const previous = entries[index - 1];
    if (previous && previous.time === time && previous.micros === micros) estimated = true;
    return trade;
  });
  return { ordered, estimated };
}

/**
 * 由交易陣列計算 KPI。maxDrawdown 依累積權益曲線的高點至低點計算。
 *
 * `accounts`：目前選取（active）的帳戶清單，Balance = 各帳戶 planSize 加總 + netPnl。
 * 單選帳戶時即為「該帳戶 planSize + 該帳戶 netPnl」；多選/全選時因 netPnl 已是所選帳戶
 * 交易的總和，公式與逐帳戶加總後再相加等價，故不需帳戶層級的損益拆分。
 * planSize 未設定的帳戶視為 0（不貢獻 Balance）。
 */
export function computeKpis(input: Trade[], accounts: Pick<Account, 'planSize'>[]): Kpis {
  const { ordered: trades, estimated } = tradeTimeline(input);
  const outcomes = summarizeOutcomes(trades);
  const { grossWin, netPnl } = outcomes;
  const drawdown = drawdownInOrder(trades);
  const maxDrawdown = drawdown?.amount ?? 0;

  // 一致性：以「日」聚合損益，計算獲利日佔交易日的比例。
  const pnlByDate = new Map<string, number>();
  for (const tr of trades) {
    pnlByDate.set(tr.date, addPnl(pnlByDate.get(tr.date) ?? 0, tr.pnl));
  }
  const tradingDays = pnlByDate.size;
  const profitableDays = [...pnlByDate.values()].filter((v) => v > 0).length;
  const consistency = tradingDays ? (profitableDays / tradingDays) * 100 : 0;

  // 恢復力：最大回撤佔總獲利的比例越小，恢復力越高。
  const recovery = grossWin > 0
    ? Math.max(0, Math.min(100, (1 - Math.abs(maxDrawdown) / grossWin) * 100))
    : 0;

  // 與回撤在同一條時間序上計算。
  let currentStreak = 0;
  let maxWinStreak = 0;
  let maxLossStreak = 0;
  for (const tr of trades) {
    if (tr.pnl === 0) currentStreak = 0;
    else if (isWin(tr)) currentStreak = Math.max(0, currentStreak) + 1;
    else currentStreak = Math.min(0, currentStreak) - 1;
    if (currentStreak > maxWinStreak) maxWinStreak = currentStreak;
    if (-currentStreak > maxLossStreak) maxLossStreak = -currentStreak;
  }

  // 最佳/最差交易日：沿用上面的日聚合結果。
  let bestDay: { date: string; pnl: number } | null = null;
  let worstDay: { date: string; pnl: number } | null = null;
  for (const [date, pnl] of pnlByDate) {
    if (bestDay === null || pnl > bestDay.pnl) bestDay = { date, pnl };
    if (worstDay === null || pnl < worstDay.pnl) worstDay = { date, pnl };
  }

  const planSizeTotal = accounts.reduce((s, a) => addPnl(s, a.planSize ?? 0), 0);

  return {
    orderedTrades: trades,
    orderEstimated: estimated,
    legacyPnlCount: trades.filter(isLegacyPnl).length,
    ...outcomes,
    maxDrawdown,
    drawdown,
    balance: addPnl(planSizeTotal, netPnl),
    consistency,
    recovery,
    currentStreak,
    maxWinStreak,
    maxLossStreak,
    bestDay,
    worstDay,
  };
}

/** 依平倉順序累積權益，回傳最大回撤（負值）。 */
export function computeMaxDrawdown(trades: Trade[]): number {
  return drawdownInOrder(tradeTimeline(trades).ordered)?.amount ?? 0;
}

/** 區間內以 0 起算的累積損益。只列出高點之後到低點（含）的交易。 */
export interface DrawdownDetails {
  amount: number;
  peak: number;
  trough: number;
  peakTrade: Trade | null;
  troughTrade: Trade;
  trades: Trade[];
}

function drawdownInOrder(ordered: Trade[]): DrawdownDetails | null {
  let running = 0;
  let peak = 0;
  let peakAt = -1;
  let deepest: { amount: number; peak: number; trough: number; from: number; to: number } | null = null;
  for (const [index, trade] of ordered.entries()) {
    running = addPnl(running, trade.pnl);
    // 同高點取最晚一次。同深度取首次到達低點，不包含之後的反彈。
    if (running >= peak) {
      peak = running;
      peakAt = index;
      continue;
    }
    const amount = addPnl(running, -peak);
    if (!deepest || amount < deepest.amount) {
      deepest = { amount, peak, trough: running, from: peakAt, to: index };
    }
  }
  if (!deepest) return null;
  const { amount, peak: high, trough, from, to } = deepest;
  return {
    amount, peak: high, trough, peakTrade: ordered[from] ?? null,
    troughTrade: ordered[to], trades: ordered.slice(from + 1, to + 1),
  };
}

/* ------------------------------------------------------------------ */
/* Equity Curve                                                        */
/* ------------------------------------------------------------------ */

export type EquityRange = 'all' | 'month' | 'quarter' | 'year' | `month:${string}`;

export interface EquityPoint {
  /** 從 1 起算的交易序號，0 為期初。繪圖抽樣時保留原始座標。 */
  i: number;
  trade: Trade | null;
  label: string | null;
  value: number;
  /**
   * 該點所屬交易日（ISO）；起始基準點為 null。
   * 曲線是**每筆交易一個點**，同一天可能有很多點，所以 X 軸不能直接拿 label 當刻度——
   * 會出現五個刻度全是「Jul 28」。呈現層用這個欄位挑出「每個日期的第一個點」當刻度。
   */
  date: string | null;
}

const MONTHS_EN_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 總覽與曲線共用半開期間。指定月份是固定年月，切帳戶後仍可比較相同月份。 */
export function tradesInRange(trades: Trade[], range: EquityRange, asOf = todayISO()): Trade[] {
  if (range === 'all') return trades;
  if (range.startsWith('month:')) {
    const prefix = range.slice(6) + '-';
    return trades.filter((trade) => trade.date.startsWith(prefix));
  }
  const now = parseISODate(asOf);
  const count = range === 'year' ? 12 : range === 'quarter' ? 3 : 1;
  const month = Math.floor(now.getMonth() / count) * count;
  const start = toISODate(new Date(now.getFullYear(), month, 1));
  const next = toISODate(new Date(now.getFullYear(), month + count, 1));
  return trades.filter((tr) => tr.date >= start && tr.date < next);
}

/**
 * 權益曲線的 X 軸刻度索引（每個交易日只取第一個點，再等距抽稀到最多 max 個）。
 *
 * 曲線是**每筆交易一個點**，同一個交易日會有很多點。若讓圖表依像素間距自行挑刻度，
 * 就會出現「五個刻度全是 Jul 28」——看起來像橫跨五天，其實是同一天的五筆交易。
 * 明確指定刻度後，軸上每個刻度都是不同日期，讀到的時間跨度才是真的。
 */
export function equityTickIndices(points: EquityPoint[], max = 6): number[] {
  const firstOfDay: number[] = [];
  const seen = new Set<string>();
  points.forEach((p, i) => {
    if (p.date !== null && !seen.has(p.date)) {
      firstOfDay.push(i);
      seen.add(p.date);
    }
  });
  if (firstOfDay.length <= max || max < 2) return firstOfDay.slice(0, Math.max(0, max));
  const step = (firstOfDay.length - 1) / (max - 1);
  // 逐一取樣後去重：抽稀時相鄰取樣點可能落在同一個索引，重複刻度會讓 Recharts 疊字。
  return [...new Set(Array.from({ length: max }, (_, k) => firstOfDay[Math.round(k * step)]))];
}

/** 累積權益資料點，供 Recharts 使用。首點為 0（起始資金基準）。 */
export function buildEquityData(
  trades: Trade[],
  range: EquityRange,
  lang: 'en' | 'zh',
) {
  return equitySeries(tradeTimeline(tradesInRange(trades, range)).ordered, lang);
}

/** 依照 KPI 的平倉順序保留每筆交易及累計值，不把整段歷史展開成函式參數。 */
export function equitySeries(ordered: Trade[], lang: 'en' | 'zh') {
  const firstYear = ordered[0]?.date.slice(0, 4);
  const crossesYears = ordered.some((trade) => !trade.date.startsWith(firstYear));
  const labels = new Map<string, string>();
  const points: EquityPoint[] = [{ i: 0, trade: null, label: null, value: 0, date: null }];
  let running = 0;
  let highIndex = 0;
  let lowIndex = 0;
  for (const trade of ordered) {
    const { date, pnl } = trade;
    let label = labels.get(date);
    if (!label) {
      label = crossesYears ? date : lang === 'zh' ? date.slice(5).replace('-', '/')
        : `${MONTHS_EN_SHORT[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8))}`;
      labels.set(date, label);
    }
    running = addPnl(running, pnl);
    // 保留第一次達到極值的原始交易序號，定位不受圖表抽樣或顯示精度影響。
    if (running > points[highIndex].value) highIndex = points.length;
    if (running < points[lowIndex].value) lowIndex = points.length;
    points.push({ i: points.length, trade, label, value: running, date });
  }
  return { points, current: running, high: points[highIndex].value, low: points[lowIndex].value, highIndex, lowIndex };
}

/** 僅限制繪圖節點數。每段的高低點照發生順序排列，期初、期末固定保留。 */
export function sampleEquity(points: EquityPoint[], limit = 1200): EquityPoint[] {
  if (points.length <= limit || points.length <= 2) return points;
  const middle = points.length - 2;
  const buckets = Math.floor((limit - 2) / 2);
  const result = [points[0]];
  for (let i = 0; i < buckets; i++) {
    const start = 1 + Math.floor(i * middle / buckets);
    const end = 1 + Math.floor((i + 1) * middle / buckets);
    let min = start;
    let max = start;
    for (let j = start + 1; j < end; j++) {
      if (points[j].value < points[min].value) min = j;
      if (points[j].value > points[max].value) max = j;
    }
    result.push(points[Math.min(min, max)]);
    if (min !== max) result.push(points[Math.max(min, max)]);
  }
  result.push(points[points.length - 1]);
  return result;
}

/** 用整分計算等距刻度，間距取 1、2、5 的十進倍數，含期初的零點。 */
export function equityMoneyTicks(low: number, high: number) {
  if (low === high) return [-1, 0, 1];
  const min = Math.round(low * 100);
  const max = Math.round(high * 100);
  const interval = Math.max(1, (max - min) / 5);
  const unit = 10 ** Math.floor(Math.log10(interval));
  const step = [unit, unit * 2, unit * 5].find((n) => n >= interval) ?? unit * 10;
  const first = Math.floor(min / step);
  const last = Math.ceil(max / step);
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step / 100);
}

/* ------------------------------------------------------------------ */
/* Trade Score radar                                                   */
/* ------------------------------------------------------------------ */

export interface RadarAxis {
  label: string;
  score: number | null; // 0–100，可評分項目不足時不計分
  raw: string;
  desc: string;
}

/** 6 軸交易評分（全部由真實交易推導）。軸標籤依專業慣例固定英文；描述依語言切換。 */
export function buildRadarAxes(kpis: Kpis, lang: 'en' | 'zh'): RadarAxis[] {
  const { winRate, profitFactor, avgWL, maxDrawdown, netPnl, consistency, recovery } = kpis;
  const ddScore = Math.max(
    5,
    Math.min(
      100,
      100 - (Math.abs(maxDrawdown) / Math.max(1, Math.abs(netPnl) + Math.abs(maxDrawdown))) * 140,
    ),
  );
  const clamp = (n: number) => Math.max(0, Math.min(100, n));

  const axes: RadarAxis[] = [
    { label: 'Win Rate', score: clamp(winRate), raw: winRate.toFixed(1) + '%', desc: lang === 'en' ? 'Share of trades closed profitably' : '獲利交易佔比' },
    { label: 'Profit Factor', score: profitFactor === null ? null : clamp((profitFactor / 3) * 100), raw: profitFactor?.toFixed(2) ?? '—', desc: lang === 'en' ? 'Gross profit ÷ gross loss' : '總獲利 ÷ 總虧損' },
    { label: 'Consistency', score: clamp(consistency), raw: Math.round(consistency) + '/100', desc: lang === 'en' ? 'Share of trading days closed profitably' : '獲利交易日佔比' },
    { label: 'Max DD', score: ddScore, raw: fmtMoneyExact(maxDrawdown), desc: lang === 'en' ? 'Resilience to peak-to-trough loss' : '對高點回落虧損的承受度' },
    {
      label: 'Avg W/L',
      score: avgWL != null ? clamp((avgWL / 3) * 100) : null,
      raw: avgWL != null ? avgWL.toFixed(1) + 'R' : '—',
      desc: lang === 'en' ? 'Average win size vs average loss' : '平均獲利與平均虧損的比值',
    },
    { label: 'Recovery', score: clamp(recovery), raw: Math.round(recovery) + '/100', desc: lang === 'en' ? 'Profit cover over drawdowns' : '獲利對回撤的覆蓋程度' },
  ];
  // 沒有交易、或只有持平時，無法由盈虧評估交易表現。
  return kpis.breakEvenCount === kpis.tradesCount ? axes.map((a) => ({ ...a, score: null })) : axes;
}

export function tradeScore(axes: RadarAxis[]): number | null {
  const scores = axes.map((a) => a.score).filter((score) => score !== null);
  return scores.length ? scores.reduce((s, score) => s + score, 0) / scores.length : null;
}

/* ------------------------------------------------------------------ */
/* Calendar                                                            */
/* ------------------------------------------------------------------ */

export interface CalendarCell {
  day: number | '';
  pnl: number | null;
  tradesCount: number;
  wins: number;
  hasData: boolean;
  weekIdx: number;
}

export interface CalendarWeek {
  cells: CalendarCell[];
  stat: {
    pnl: number;
    tradesCount: number;
    wins: number;
    winRate: number;
    hasData: boolean;
  };
}

export interface MonthSummary {
  month: string;
  tradingDays: number;
  tradesCount: number;
  wins: number;
  pnl: number;
  hasLegacyPnl: boolean;
}

/**
 * 月曆（週日開頭，依月份長度 4–6 週 + 週統計），由真實交易依日聚合。
 * monthOffset 0 = 本月；只聚合「顯示中的年月」的交易，任何月份都有真資料。
 */
export function buildCalendar(monthOffset = 0, trades: Trade[] = []): {
  cells: CalendarCell[];
  weeks: CalendarWeek[];
  summary: MonthSummary;
  year: number;
  monthIdx: number;
} {
  const now = today();
  const base = new Date(now.getFullYear(), now.getMonth(), 1);
  base.setMonth(base.getMonth() + monthOffset);
  const year = base.getFullYear();
  const monthIdx = base.getMonth();
  const firstDow = base.getDay(); // 0 = Sunday
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const weeksCount = Math.ceil((firstDow + daysInMonth) / 7);

  // 依日聚合「顯示中的年月」的真實交易。
  const month = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
  const monthPrefix = month + '-';
  let hasLegacyPnl = false;
  const byDay = new Map<number, { pnl: number; tradesCount: number; wins: number }>();
  for (const tr of trades) {
    if (tr.date.startsWith(monthPrefix) === false) continue;
    if (isLegacyPnl(tr)) hasLegacyPnl = true;
    const dayNum = Number(tr.date.slice(8, 10));
    const agg = byDay.get(dayNum) ?? { pnl: 0, tradesCount: 0, wins: 0 };
    agg.pnl = addPnl(agg.pnl, tr.pnl);
    agg.tradesCount += 1;
    if (isWin(tr)) agg.wins += 1;
    byDay.set(dayNum, agg);
  }

  const cells: CalendarCell[] = [];
  const weekBuckets: CalendarCell[][] = Array.from({ length: weeksCount }, () => []);

  for (let i = 0; i < weeksCount * 7; i++) {
    const dayNum = i - firstDow + 1;
    const inMonth = dayNum >= 1 && dayNum <= daysInMonth;
    const agg = inMonth ? byDay.get(dayNum) : undefined;
    const weekIdx = Math.floor(i / 7);
    const cell: CalendarCell = {
      day: inMonth ? dayNum : '',
      // **不在這裡捨入。** 原本是 Math.round(agg.pnl)，造成兩個問題：
      // 1. 週合計是把已捨入的每日值再相加（見下方 weeks 的 reduce），誤差逐日累積——
      //    同一個月的日曆加總 +$202、交易日誌逐筆加總 +$199、儀表板 KPI +$200。
      // 2. Math.round(-62.5) = -62（JS 的 .5 一律往 +∞），而顯示層的 fmtMoney 走
      //    「絕對值捨入再補號」= -63。同一筆 -62.50 在兩個畫面長成兩個數字。
      // 原則：聚合一律用原值，只在顯示層捨入一次。
      pnl: agg ? agg.pnl : null,
      tradesCount: agg?.tradesCount ?? 0,
      wins: agg?.wins ?? 0,
      hasData: agg !== undefined,
      weekIdx,
    };
    cells.push(cell);
    weekBuckets[weekIdx].push(cell);
  }

  const weeks: CalendarWeek[] = weekBuckets.map((wk) => {
    const withData = wk.filter((c) => c.hasData);
    const pnl = withData.reduce((s, c) => addPnl(s, c.pnl ?? 0), 0);
    const tradesCount = withData.reduce((s, c) => s + c.tradesCount, 0);
    const wins = withData.reduce((s, c) => s + c.wins, 0);
    const winRate = tradesCount ? Math.round((wins / tradesCount) * 100) : 0;
    return { cells: wk, stat: { pnl, tradesCount, wins, winRate, hasData: withData.length > 0 } };
  });

  const summary: MonthSummary = { month, tradingDays: byDay.size, tradesCount: 0, wins: 0, pnl: 0, hasLegacyPnl };
  for (const { stat } of weeks) {
    summary.pnl = addPnl(summary.pnl, stat.pnl);
    summary.tradesCount += stat.tradesCount;
    summary.wins += stat.wins;
  }
  return { cells, weeks, year, monthIdx, summary };
}
