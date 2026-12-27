import { PORTFOLIO } from './apiConfig';
import type { Trade } from '@/types/trade';
import { findInstrument } from './instruments';
import { stripFloatNoise } from './priceFormat';
import { currentMonthIdx, currentYear, toISODate } from './today';

/**
 * 確定性亂數與交易產生器（參考測試的帶乘數商品情境：
 * MNQ/MES/MGC/MCL 為主，pnl = 跳動數 × tickSize × pointValue × 口數）。
 * 讓 mock 模式（無 VITE_API_BASE_URL）能以穩定、可重現的假資料驅動 Dashboard。
 * 之後 features/trades 的 query hook 可無痛切換到後端 GET /api/trades。
 */

/** mock 模式的商品代號抽樣池（對得到 lib/instruments.ts 規格）。 */
const SYMBOL_POOL = ['MNQ', 'MES', 'MGC', 'MCL'];

/** 各商品的合理價格區間（與後端 Migration0019 seed 的區間一致）。 */
const PRICE_RANGES: Record<string, { low: number; high: number }> = {
  MNQ: { low: 21000, high: 23000 },
  MES: { low: 5900, high: 6300 },
  MGC: { low: 2300, high: 2700 },
  MCL: { low: 65, high: 85 },
};

const TAG_POOL = ['breakout', 'trend', 'reversal', 'news', 'gap', 'manual'];

/** 與原型相同的 seeded RNG，回傳 0–1。 */
export function seededRand(seed: number): number {
  const r = Math.sin(seed * 12.9898) * 43758.5453;
  return r - Math.floor(r);
}

/** 由 accountId 推導穩定的 seed offset。 */
function accountSeed(accountId: string): number {
  let h = 0;
  for (let i = 0; i < accountId.length; i++) {
    h = (h * 31 + accountId.charCodeAt(i)) % 97;
  }
  return h;
}

/**
 * 把價格對齊到商品的最小跳動單位。
 *
 * 乘回去會產生浮點雜訊（`Math.round(73.85 / 0.01) * 0.01` → `73.85000000000001`），
 * 那個尾巴會一路流進顯示層被誤判成「資料真的有 14 位小數」。在產資料當下就消掉，
 * 格式化端另有一層防禦（資料也可能來自後端或匯入）。
 */
function snap(price: number, tickSize: number): number {
  return stripFloatNoise(Math.round(price / tickSize) * tickSize);
}

function buildTrades(seedOffset: number): Omit<Trade, 'accountId'>[] {
  const off = seedOffset || 0;
  const trades: Omit<Trade, 'accountId'>[] = [];
  for (let i = 0; i < 24; i++) {
    const seed = i + 1 + off * 41.7;
    const symbol = SYMBOL_POOL[(i + Math.floor(off)) % SYMBOL_POOL.length];
    const instrument = findInstrument(symbol)!;
    const range = PRICE_RANGES[symbol];

    const side = seededRand(seed * 3.1) > 0.45 ? 'Long' : 'Short';
    const qty = 1 + Math.floor(seededRand(seed * 4.4) * 4); // 1–4 口

    const riskTicks = 8 + Math.floor(seededRand(seed * 5.9) * 30); // 8–37 跳動
    const win = seededRand(seed * 7.7) > 0.4;
    const rTarget = win ? 0.5 + seededRand(seed * 5.3) * 2.5 : -(0.4 + seededRand(seed * 9.1) * 0.9);
    let moveTicks = Math.round(rTarget * riskTicks);
    if (moveTicks === 0) moveTicks = win ? 1 : -1;

    const entry = snap(range.low + seededRand(seed * 1.7) * (range.high - range.low), instrument.tickSize);
    const move = moveTicks * instrument.tickSize;
    const risk = riskTicks * instrument.tickSize;
    const isLong = side === 'Long';
    const exit = isLong ? entry + move : entry - move;
    const stopLoss = isLong ? entry - risk : entry + risk;

    const pnl = Math.round(move * instrument.pointValue * qty * 100) / 100;
    const charges = Math.round(instrument.roundTripFee * qty * 100) / 100;

    // 與後端 seed 一致：本月第 1–30 天（短月由 Date 自動進位無妨，僅 demo 用）。
    const day = 1 + Math.floor(seededRand(seed * 6.6) * 30);
    const date = toISODate(new Date(currentYear(), currentMonthIdx(), day));
    const tags = [TAG_POOL[(i + Math.floor(off)) % TAG_POOL.length]];
    trades.push({
      id: String(i),
      sym: symbol,
      side,
      pnl,
      entry,
      exit,
      qty,
      date,
      tags,
      // mock 資料沒有真實進／出場時間戳，持倉時間不編造（與後端／貼上匯入的誠信原則一致，
      // 讓 mock 模式與真實模式的誠實度一致）。
      holdingMinutes: null,
      stopLoss,
      charges,
    });
  }
  trades.sort((a, b) => b.date.localeCompare(a.date));
  return trades;
}

/** 產生某帳戶的交易（id 前綴帳戶，確保跨帳戶唯一）。 */
export function getTradesForAccount(accountId: string): Trade[] {
  if (PORTFOLIO) return [];
  const seed = accountSeed(accountId);
  return buildTrades(seed).map((tr) => ({
    ...tr,
    id: `${accountId}#${tr.id}`,
    accountId,
  }));
}

/** 合併多帳戶交易（多選帳戶時所有交易一併呈現）。 */
export function getTradesForAccounts(accountIds: string[]): Trade[] {
  return accountIds.flatMap((id) => getTradesForAccount(id));
}
