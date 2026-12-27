import type { Instrument } from '@/types/trade';
import { findInstrument } from './instruments';

/**
 * 價格顯示位數。
 *
 * 寫死兩位小數會讓不同商品的價格失真到看不出差別：M6E（tickSize 0.0001）
 * 進場 1.1000、出場 1.1010，損益算得完全正確（+$13），但兩者都印成「1.10」——
 * **看起來進出場同價卻賺了 13 塊**。使用者無從判斷是自己記錯還是 app 算錯。
 *
 * 位數由商品的 `tickSize` 推導：報價跳動最小單位有幾位小數，價格就至少顯示幾位。
 */

/** 查不到商品規格時的位數。沿用改動前的行為，不讓未知商品的顯示突然變樣。 */
export const DEFAULT_PRICE_DECIMALS = 2;

/** 上限：防止浮點數表示誤差（例如 0.1+0.2）把位數撐到荒謬長度。 */
const MAX_PRICE_DECIMALS = 8;

/**
 * 消去二進位浮點表示誤差。
 *
 * `Math.round(p / tick) * tick` 這種「除回去再乘回來」的算法會產生
 * `73.85000000000001` 這類尾巴，而它在字串化後看起來就像「這筆資料有 14 位小數」。
 * 超過 8 位的一律視為雜訊；8 位以內的照原樣保留，真實的 `.5` 不會被抹掉。
 *
 * 產資料端與格式化端**都要用**：產資料端消掉才不會把雜訊存進資料，
 * 格式化端仍要防禦，因為資料也可能來自後端或匯入。
 */
export function stripFloatNoise(value: number): number {
  return Number.isFinite(value) ? Number(value.toFixed(MAX_PRICE_DECIMALS)) : value;
}

/**
 * 數字實際帶幾位小數（用於避免顯示位數少於資料本身，見 fmtPrice）。
 *
 * **先消浮點雜訊再數位數。** 沒有這一步的話，`String(73.85000000000001)` 會被讀成
 * 「這筆資料有 14 位小數」，於是印出 `73.85000000`——同一欄出現 `73.85000000`、
 * `21932.25`、`2381.8` 三種格式。雜訊來自 `Math.round(p / tick) * tick` 這類乘回去的算法。
 *
 * 消雜訊用 `toFixed(MAX_PRICE_DECIMALS)` 再轉回數字：8 位以外的都是二進位表示誤差，
 * 8 位以內的（例如 MYM 記到 44150.5 的那個 .5）原封不動保留——
 * 「不要把資料裡真的有的位數藏起來」這個原意必須同時成立，否則就是把回歸修成另一個 bug。
 */
function decimalsOf(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const s = String(stripFloatNoise(value));
  const exp = s.match(/(?:\.(\d+))?e-(\d+)$/i);
  if (exp) return Math.min(MAX_PRICE_DECIMALS, Number(exp[2]) + (exp[1]?.length ?? 0));
  const dot = s.indexOf('.');
  return dot === -1 ? 0 : Math.min(MAX_PRICE_DECIMALS, s.length - dot - 1);
}

/**
 * 由 tickSize 推導最小顯示位數。
 * tickSize 1 → 0 位（YM/MYM 報價是整數點）、0.25 → 2 位、0.0001 → 4 位。
 */
export function priceDecimals(tickSize: number | null | undefined): number {
  if (tickSize == null || !Number.isFinite(tickSize) || tickSize <= 0) return DEFAULT_PRICE_DECIMALS;
  return decimalsOf(tickSize);
}

/**
 * 依商品規格格式化價格。
 *
 * 取「tickSize 推導的位數」與「數值本身實際的位數」較大者：
 * 前者保證同商品的價格對齊且看得出跳動，後者保證**不會把資料裡真的存在的位數藏起來**——
 * 例如 MYM（tickSize 1）記到 44150.5 時仍顯示 .5，而不是四捨五入成 44151 讓人以為記錯。
 * 少顯示位數正是本次要修的那個 bug，不能在別的商品上再犯一次。
 *
 * @param value 價格。
 * @param instrument 商品規格；未提供或查無時退回 <see cref="DEFAULT_PRICE_DECIMALS"/>。
 */
export function fmtPrice(value: number, instrument?: Instrument | null): string {
  if (!Number.isFinite(value)) return '—';
  const tickDp = instrument ? priceDecimals(instrument.tickSize) : DEFAULT_PRICE_DECIMALS;
  return value.toFixed(Math.max(tickDp, decimalsOf(value)));
}

/**
 * 依代號格式化價格的便利版。
 *
 * `instruments` 在 mock 模式是本地常數、API 模式是後端來的，兩邊都走 `findInstrument`，
 * 所以只要呼叫端把當下的 instruments 傳進來就會用到權威值。
 */
export function fmtPriceBySymbol(value: number, symbol: string, instruments?: Instrument[]): string {
  return fmtPrice(value, findInstrument(symbol, instruments));
}
