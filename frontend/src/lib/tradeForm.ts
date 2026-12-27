import type { Instrument, Trade, TradeSide } from '@/types/trade';
import { findInstrument } from './instruments';
import { tradeElapsedMs } from './tradeTime';
import { todayISO } from './today';

/** Add/Edit Trade 表單的輸入（選填欄位供券商報表匯入帶入原始值）。 */
export interface TradeFormInput {
  sym: string;
  side: TradeSide;
  entry: number;
  exit: number;
  qty: number;
  /** 交易日期（ISO <c>yyyy-MM-dd</c>）。 */
  date: string;
  tags: string[];
  /** 明確帶入的淨損益（期貨等有合約乘數的商品；未帶入時以價差計算）。 */
  pnl?: number;
  pnlSource?: Trade['pnlSource'];
  recalculatePnl?: boolean;
  replaceTimes?: boolean;
  /** 手續費（選填）。 */
  charges?: number;
  /** 進場時間（ISO 字串，選填）。 */
  openedAt?: string;
  /** 出場時間（ISO 字串，選填）。 */
  closedAt?: string;
  /**
   * 交易備註（**純文字**，上限 200 字元；空值一律 null）。
   *
   * 不參與任何計算，也不在前後端計算鏡射的範圍內——`computeTradeFields` 完全不讀它。
   * 刻意是純文字而非 HTML：這欄和日記的富文本是兩件事，
   * 套 `sanitizeNotes()`（HTML 白名單）只會把 `<` `&` 這些正常字元弄壞。
   */
  notes?: string | null;
}

/**
 * 由表單輸入計算衍生欄位的結果。
 */
export interface ComputedTradeFields {
  /** 以分核對儲存範圍及精度，供預覽與輸入驗證共用。 */
  amountIssue?: 'pnl' | 'charges';
  pnl: number;
  grossPnl: number;
  pnlSource: Trade['pnlSource'];
  /** 手續費（有商品規格時自動帶 口數×round_trip_fee，可被 input.charges 覆寫；無規格且未帶入時為 null）。 */
  charges: number | null;
  /** 持倉分鐘數；僅在使用者實際帶入進／出場時間戳時才計算，缺時間戳為 null（不得編造假值）。 */
  holdingMinutes: number | null;
  tags: string[];
  date: string;
  sym: string;
  side: TradeSide;
}

export const EMPTY_TRADE_FORM: TradeFormInput = {
  sym: '',
  side: 'Long',
  entry: 0,
  exit: 0,
  qty: 0,
  date: '',
  tags: [],
};


/** 所有入口共用正整數限制，避免截斷小數或尾碼。 */
export function parseTradeQuantity(raw: string): number | null {
  const value = Number(raw);
  return /^\d+$/.test(raw.trim()) && value > 0 && value <= 2147483647 ? value : null;
}

/** 超過資料庫或 JS 可安全表示的精度時拒絕，避免靜默改價。 */
export function parseTradeDecimal(raw: string, scale: 2 | 8): number | null {
  const text = raw.trim();
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text)) return null;
  const [whole, fraction = ''] = text.replace(/^[+-]/, '').split('.');
  if (whole.replace(/^0+/, '').length > (scale === 8 ? 14 : 16) || fraction.replace(/0+$/, '').length > scale) return null;
  const value = Number(text);
  const digits = (whole || '0') + fraction.slice(0, scale).padEnd(scale, '0');
  return BigInt(digits) === scaled(Math.abs(value), scale) ? value : null;
}

/** 報價八位、點值四位，乘積保留十二位。先扣費，最後才將正負半分對稱捨入。 */
function scaled(value: number, places: number): bigint {
  return BigInt(value.toFixed(places).replace('.', ''));
}

function roundedCents(value: bigint): bigint {
  const magnitude = value < 0n ? -value : value;
  const cents = (magnitude + 5_000_000_000n) / 10_000_000_000n;
  return value < 0n ? -cents : cents;
}

/** numeric(18,2) 可存十六位整數。浮點轉換後也必須能還原原本的分數。 */
function fitsAmount(value: number, cents: bigint): boolean {
  return Math.abs(value) < 1e16 && scaled(value, 2) === cents;
}

/** 自動試算扣一次手續費，明確淨額及編輯未動過的原值優先。與 TradeService 同步。 */
export function computeTradeFields(input: TradeFormInput, instrument?: Instrument, existing?: Trade): ComputedTradeFields {
  const side: TradeSide = input.side === 'Short' ? 'Short' : 'Long';
  const sym = input.sym.trim().toUpperCase();
  const sameTerms = existing && !input.recalculatePnl && sym === existing.sym && side === existing.side
    && input.qty === existing.qty && input.entry === existing.entry && input.exit === existing.exit;
  const keepAmounts = existing && !input.recalculatePnl && input.pnl === existing.pnl
    && (input.charges ?? null) === (existing.charges ?? null);
  const explicitFees = input.charges ?? (sameTerms || keepAmounts ? existing.charges : undefined);
  const feeCents = explicitFees != null ? scaled(explicitFees, 2)
    : sameTerms || keepAmounts || input.pnlSource || !instrument ? null
    : scaled(instrument.roundTripFee, 2) * BigInt(input.qty);
  const charges = explicitFees ?? (feeCents == null ? null : Number(feeCents) / 100);
  const preserve = keepAmounts || (sameTerms && charges === (existing.charges ?? null)
    && (input.pnl == null || input.pnl === existing.pnl));
  const diff = (scaled(input.exit, 8) - scaled(input.entry, 8)) * (side === 'Long' ? 1n : -1n);
  const gross = diff * scaled(instrument?.pointValue ?? 1, 4) * BigInt(input.qty);
  const original = preserve ? existing.pnl : input.pnl;
  const netCents = roundedCents(gross - (feeCents ?? 0n) * 10_000_000_000n);
  const pnl = original ?? Number(netCents) / 100;
  const amountIssue = charges != null && feeCents != null && !fitsAmount(charges, feeCents) ? 'charges'
    : original == null && !fitsAmount(pnl, netCents) ? 'pnl' : undefined;
  let pnlSource = preserve ? existing.pnlSource : input.pnl == null ? 'calculated' : input.pnlSource ?? 'provided';
  if (keepAmounts && !sameTerms && pnlSource === 'calculated') pnlSource = 'provided';
  const date = input.date || todayISO();
  const holdingMinutes = input.openedAt && input.closedAt
    ? Math.max(0, Math.round(tradeElapsedMs(input.openedAt, input.closedAt) / 60000))
    : null;
  const tags = input.tags.map((tag) => tag.trim()).filter(Boolean);
  return {
    pnl,
    ...(amountIssue && { amountIssue }),
    grossPnl: Number(roundedCents(gross)) / 100,
    pnlSource,
    charges,
    holdingMinutes,
    tags,
    date,
    sym,
    side,
  };
}

/**
 * 計算單筆交易的 R 倍數。
 *
 * **2026-07 改版**：R = 該筆 `pnl` ÷ 使用者全部歷史（全帳戶、全日期）的平均虧損金額，
 * 不再用停損距離推導（後端切片＋`GET /api/trades/average-loss`，見該端點契約與
 * `features/trades/useAverageLoss`）。
 *
 * R 現在是**衍生聚合值**：分母 `averageLoss` 會隨使用者新增虧損交易而變動，
 * 因此呼叫端**不得快取或存下算好的 R**，每次顯示都要用當下的 `averageLoss` 現算。
 *
 * `averageLoss` 為 `null`（使用者尚無任何虧損交易）或非正值時回傳 `null`——
 * 呼叫端顯示「—」，**不得除以零、不得 fallback 到任何數字**，那是與 `SeededRand`
 * 編造假資料同一家族的問題。
 */
export function computeR(pnl: number, averageLoss: number | null): number | null {
  if (averageLoss == null || !Number.isFinite(averageLoss) || !Number.isFinite(pnl)) return null;
  // 兩個輸入均已入帳到分。先換成整數，避免 0.15 / 0.10 略小於 1.5。
  const lossCents = Math.round(averageLoss * 100);
  if (lossCents < 1) return null;
  const pnlCents = Math.round(pnl * 100);
  return pnlCents === 0 ? 0 : pnlCents / lossCents;
}

/** 報表、交易清單與匯出共同使用的 R 區間邊界。 */
export const R_EDGES: readonly number[] = [-1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5];

const rFormats = [1, 2, 3, 4].map((digits) => new Intl.NumberFormat('en-US', {
  useGrouping: false, minimumFractionDigits: digits, maximumFractionDigits: digits,
}));

/** 若捨入會讓損益看似打平或落在另一個區間，才增加位數。 */
function roundedR(r: number, digits: 1 | 2): string | null {
  for (let i = digits - 1; i < rFormats.length; i++) {
    const text = rFormats[i].format(r);
    const value = Number(text);
    if (value === r || !R_EDGES.includes(value)) return text;
  }
  return null;
}

/** CSV 必須維持可讀取的數字，即使比值非常接近區間邊界。 */
export function csvR(r: number | null): string {
  return r == null ? '' : roundedR(r, 2) ?? String(r);
}

/** 清單與試算預設一位，報表明細預設兩位。超過四位以關係式或科學記號保留方向。 */
export function formatR(pnl: number, averageLoss: number | null, digits: 1 | 2 = 1): string {
  const r = computeR(pnl, averageLoss);
  if (r == null) return '—';
  const text = roundedR(r, digits);
  if (text != null) return text + 'R';
  const edge = Math.round(r * 2) / 2;
  if (edge === 0) return r.toExponential(0) + 'R';
  return (r < edge ? '<' : '>') + edge + 'R';
}

/** 兩位數補零（時：分字串用）。 */
function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** 由 ISO 字串取本地時間的 `HH:mm`（供 `<input type="time">` 預填）；無值回傳空字串。 */
export function toLocalTimeInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 兩個 ISO 時間戳是否落在不同的本地日曆日（用於編輯模式預判「這筆本來就是跨夜」）。 */
export function isDifferentLocalDay(aIso: string, bIso: string): boolean {
  const a = new Date(aIso);
  const b = new Date(bIso);
  return a.getFullYear() !== b.getFullYear() || a.getMonth() !== b.getMonth() || a.getDate() !== b.getDate();
}

/**
 * 把交易日期（`yyyy-MM-dd`）與 `<input type="time">` 的值（`HH:mm`）組成本地時間的 ISO 字串。
 * `dayOffset` 用於「隔日平倉」：出場時間早於進場時間又勾選跨夜時，把出場日往後推一天。
 *
 * 沿用 `lib/pasteImport.ts` 既有慣例：`new Date(y, m-1, d, hh, mm)` 建構本地時間再 `toISOString()`，
 * 沒有新的時區決策。任一欄留空回傳 `undefined`（該筆不帶時間戳，`computeTradeFields` 維持 null，不編造）。
 */
export function combineLocalDateTime(dateStr: string, time: string, dayOffset = 0): string | undefined {
  if (!dateStr || !time) return undefined;
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  if ([y, m, d, hh, mm].some((n) => Number.isNaN(n))) return undefined;
  return new Date(y, m - 1, d + dayOffset, hh, mm, 0, 0).toISOString();
}

/**
 * 進／出場時間（`HH:mm`）輸入是否需要使用者用「隔日平倉」勾選框解歧義。
 *
 * 只有「出場早於進場」（`exitTime < entryTime`）才算歧義——`type="time"` 沒有日期，
 * 出場看起來比進場早時，唯一可能是打錯字或這筆真的跨夜，需要使用者當場澄清。
 *
 * 刻意**不擋**的兩種情境（皆已實測／有測試釘住，不是漏擋）：
 * - `exitTime === entryTime`：分鐘精度下的同分鐘進出是真實存在的快速 scalp，0 分鐘是誠實答案，
 *   不是編造——我們要防的是系統發明使用者沒輸入的數字，不是使用者自己打的、看起來不合理的值。
 * - 只填其中一欄：進場時段分析只需要 openedAt；持倉時間分析需要兩者皆有，
 *   缺一邊時 `computeTradeFields` 本就回傳 null，不必在這裡額外阻擋。
 */
export function needsOvernightResolution(entryTime: string, exitTime: string): boolean {
  return entryTime !== '' && exitTime !== '' && exitTime < entryTime;
}

/**
 * 找出「最常用」商品：以出現次數最多的 sym 為準；次數平手時取最近日期者。
 * 無交易（空陣列）時回傳 null（呼叫端據此不預填）。
 *
 * 用於 Add Trade（新增模式）預填 Symbol 欄位。
 */
export function mostUsedSymbol(trades: Pick<Trade, 'sym' | 'date'>[]): string | null {
  if (trades.length === 0) return null;
  // 每個 sym 累計出現次數與最近日期（ISO 字串可直接字典序比較）。
  const stats = new Map<string, { count: number; latest: string }>();
  for (const tr of trades) {
    const cur = stats.get(tr.sym);
    if (cur) {
      cur.count += 1;
      if (tr.date > cur.latest) cur.latest = tr.date;
    } else {
      stats.set(tr.sym, { count: 1, latest: tr.date });
    }
  }
  let best: string | null = null;
  let bestStat: { count: number; latest: string } | null = null;
  for (const [sym, stat] of stats) {
    if (
      bestStat === null ||
      stat.count > bestStat.count ||
      (stat.count === bestStat.count && stat.latest > bestStat.latest)
    ) {
      best = sym;
      bestStat = stat;
    }
  }
  return best;
}

/**
 * 商品清單的基準順序（使用者裁定 2026-07-29）：這八檔照此順序排最前面，
 * 其餘商品維持原始相對順序接在後面。清單裡沒有的代號自動略過。
 *
 * 與 <see cref="sortSymbolsByUsage"/> 的關係：先套基準序再依使用頻率排——
 * 還沒有交易紀錄時看到的就是基準序；開始交易後常用者優先，頻率平手退回基準序。
 */
export const PREFERRED_SYMBOL_ORDER = ['MNQ', 'MES', 'MYM', 'MGC', 'NQ', 'ES', 'YM', 'GC'];

/** 把 <see cref="PREFERRED_SYMBOL_ORDER"/> 套到商品清單上（見其註解）。 */
export function applyPreferredOrder(symbols: string[]): string[] {
  const rank = new Map(PREFERRED_SYMBOL_ORDER.map((sym, i) => [sym, i]));
  return symbols
    .map((sym, index) => ({ sym, index, rank: rank.get(sym) ?? PREFERRED_SYMBOL_ORDER.length }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.sym);
}

/**
 * 依使用頻率排序商品清單（使用者要求：常用商品要排前面，不然「常用的反而在後面」）。
 * 判準與 <see cref="mostUsedSymbol"/> 同一套：交易筆數多者在前；筆數平手取最近交易日；
 * 完全沒交易過的商品維持原始順序、整組排在有交易者之後。
 *
 * 用於 Add/Edit Trade 的商品 chip 列排序（桌機與手機同一列）。
 */
export function sortSymbolsByUsage(symbols: string[], trades: Pick<Trade, 'sym' | 'date'>[]): string[] {
  const count = new Map<string, number>();
  const latest = new Map<string, string>();
  for (const tr of trades) {
    count.set(tr.sym, (count.get(tr.sym) ?? 0) + 1);
    if ((latest.get(tr.sym) ?? '') < tr.date) latest.set(tr.sym, tr.date);
  }
  return symbols
    .map((sym, index) => ({ sym, index, count: count.get(sym) ?? 0, latest: latest.get(sym) ?? '' }))
    .sort(
      (a, b) =>
        b.count - a.count ||
        (a.latest < b.latest ? 1 : a.latest > b.latest ? -1 : 0) ||
        a.index - b.index,
    )
    .map((entry) => entry.sym);
}

/**
 * 新增交易表單的帳戶預填規則（使用者裁定）：
 * **剛好一個帳戶被勾選 → 預填它；勾選 0 個或多於一個 → 不預填，回傳空字串。**
 *
 * 理由：勾選多於一個帳戶時，系統真的不知道這筆該記到哪一個——預填任何一個看起來合理的選項
 * 都是任意猜測，而使用者十之八九不會注意到被猜錯，那就只是把「記錯帳戶」的問題換了個地方發生。
 * 未勾選任何帳戶（理論上不該發生，但防呆）同樣不預填，避免帶出上一輪殘留的假值。
 */
export function prefillAccountId(activeAccountIds: string[]): string {
  return activeAccountIds.length === 1 ? activeAccountIds[0] : '';
}

/** 由表單輸入建立一筆新的 Trade（mock 模式用；symbol 對得到 instruments 規格時自動算期貨損益）。 */
export function buildMockTrade(accountId: string, input: TradeFormInput, id: string, existing?: Trade): Trade {
  const openedAt = input.openedAt ?? (input.replaceTimes ? undefined : existing?.openedAt ?? undefined);
  const closedAt = input.closedAt ?? (input.replaceTimes ? undefined : existing?.closedAt ?? undefined);
  const c = computeTradeFields({ ...input, openedAt, closedAt }, findInstrument(input.sym), existing);
  return {
    id,
    accountId,
    sym: c.sym,
    side: c.side,
    entry: input.entry,
    exit: input.exit,
    qty: input.qty,
    date: c.date,
    pnl: c.pnl,
    pnlSource: c.pnlSource,
    tags: c.tags,
    holdingMinutes: existing && openedAt === (existing.openedAt ?? undefined) && closedAt === (existing.closedAt ?? undefined)
      ? existing.holdingMinutes : c.holdingMinutes,
    stopLoss: existing?.stopLoss ?? null,
    charges: c.charges,
    openedAt: openedAt ?? null,
    closedAt: closedAt ?? null,
    // 空字串與全空白一律存 null（與後端契約一致：送 null／""／全空白都存 null）。
    notes: input.notes?.trim() ? input.notes.trim() : null,
  };
}
