import { PORTFOLIO } from './apiConfig';
import type { Instrument } from '@/types/trade';

/**
 * 16 組測試用商品規格。正式示範頁使用 lib/etfs.json。
 * mock 模式（無 VITE_API_BASE_URL）直接使用；API 模式改由 GET /api/instruments 取得權威值
 * （見 features/instruments/useInstruments.ts）。
 */
export const INSTRUMENTS: Instrument[] = PORTFOLIO ? [] : [
  // 股票指數
  { symbol: 'MNQ', name: 'Micro E-mini Nasdaq-100', pointValue: 2, tickSize: 0.25, roundTripFee: 1.34 },
  { symbol: 'NQ', name: 'E-mini Nasdaq-100', pointValue: 20, tickSize: 0.25, roundTripFee: 4.28 },
  { symbol: 'MES', name: 'Micro E-mini S&P 500', pointValue: 5, tickSize: 0.25, roundTripFee: 1.34 },
  { symbol: 'ES', name: 'E-mini S&P 500', pointValue: 50, tickSize: 0.25, roundTripFee: 4.28 },
  { symbol: 'M2K', name: 'Micro E-mini Russell 2000', pointValue: 5, tickSize: 0.1, roundTripFee: 1.34 },
  { symbol: 'RTY', name: 'E-mini Russell 2000', pointValue: 50, tickSize: 0.1, roundTripFee: 4.28 },
  { symbol: 'MYM', name: 'Micro E-mini Dow ($0.50)', pointValue: 0.5, tickSize: 1, roundTripFee: 1.34 },
  { symbol: 'YM', name: 'E-mini Dow ($5)', pointValue: 5, tickSize: 1, roundTripFee: 4.28 },
  // 金屬
  { symbol: 'MGC', name: 'Micro Gold', pointValue: 10, tickSize: 0.1, roundTripFee: 1.34 },
  { symbol: 'GC', name: 'Gold', pointValue: 100, tickSize: 0.1, roundTripFee: 4.28 },
  { symbol: 'SIL', name: 'Micro Silver (1,000 oz)', pointValue: 1000, tickSize: 0.005, roundTripFee: 1.34 },
  { symbol: 'SI', name: 'Silver (5,000 oz)', pointValue: 5000, tickSize: 0.005, roundTripFee: 4.28 },
  // 能源
  { symbol: 'MCL', name: 'Micro WTI Crude Oil', pointValue: 100, tickSize: 0.01, roundTripFee: 1.34 },
  { symbol: 'CL', name: 'Crude Oil (WTI)', pointValue: 1000, tickSize: 0.01, roundTripFee: 4.28 },
  // 外匯
  { symbol: 'M6E', name: 'Micro EUR/USD', pointValue: 12500, tickSize: 0.0001, roundTripFee: 1.34 },
  { symbol: '6E', name: 'Euro FX', pointValue: 125000, tickSize: 0.00005, roundTripFee: 4.28 },
];

// 合約月份字母（CME 標準）：F=1月 G=2月 H=3月 J=4月 K=5月 M=6月 N=7月 Q=8月 U=9月 V=10月 X=11月 Z=12月。
// 後接 1–2 位數字才視為月份碼（例如 U6、Z25），單獨一個月份字母（如 MNQ 結尾的 Q）不算。
const MONTH_CODE_SUFFIX = /^(.+?)[FGHJKMNQUVXZ]\d{1,2}$/;

/** 去掉結尾的合約月份碼（月份字母＋1–2 位數字）；不符合就原樣回傳。 */
function stripMonthCode(symbol: string): string {
  const m = MONTH_CODE_SUFFIX.exec(symbol);
  return m ? m[1] : symbol;
}

/**
 * 由使用者輸入的原始代號，依序產生候選清單供比對商品規格。
 *
 * 真實券商匯出的商品代號常帶合約月份／交易所前綴（thinkorswim 的 `/MNQ`、NinjaTrader 的
 * `MNQ 09-26`、多數平台的 `MNQU6`），但商品規格表只收裸代號（`MNQ`）。精確比對對這些真實
 * 寫法全部落空，靜默 fallback 成 pointValue = 1，導致含乘數的損益被靜默算成現貨價差。
 *
 * **設計原則：候選清單、依序比對、先命中先贏，不「先改寫再比對」。**
 * 先改寫的作法有機會把本來就正確的代號（`M6E`、`6E` 這種本身含數字的）改壞；候選清單法
 * 把原始（未正規化）寫法放最前面，正規化後的寫法排在後面，因此正規化永遠不會造成回歸——
 * 最壞情況只是多試幾個候選都沒中。
 *
 * 順序（第一個對到已知商品規格的候選即勝出，呼叫端逐一比對）：
 * 1. `trim().toUpperCase()` 原樣
 * 2. 去掉開頭的 `/`（thinkorswim：`/MNQ`）
 * 3. 取第一個空白之前的部分（NinjaTrader：`MNQ 09-26`）
 * 4. 去掉結尾的合約月份碼（`MNQU6`、`MESZ25`）
 * 5. 上述組合（例如 `/MNQU6` 需要「去斜線」＋「去月份碼」）
 *
 * **必須與後端 `Chi.TradeLog.Common.Text.SymbolText.NormalizeCandidates` 完全鏡射**
 * （同樣的候選產生順序、同樣的月份碼正則）——這是前後端計算鏡射不變量在代號正規化這個
 * 子問題上的體現，兩邊各自有一份內容相同的測試表釘住。
 */
export function normalizeSymbolCandidates(raw: string): string[] {
  const clean = raw.trim().toUpperCase();
  const bases: string[] = [];
  const add = (s: string) => {
    if (s.length > 0 && !bases.includes(s)) bases.push(s);
  };

  add(clean);
  const noSlash = clean.startsWith('/') ? clean.slice(1) : clean;
  add(noSlash);
  const firstToken = clean.split(/\s+/)[0] ?? clean;
  add(firstToken);
  const firstTokenNoSlash = firstToken.startsWith('/') ? firstToken.slice(1) : firstToken;
  add(firstTokenNoSlash);

  // 上面四個候選各自再嘗試去掉月份碼（涵蓋「去斜線／取首段」＋「去月份碼」的組合，例如 /MNQU6）。
  for (const s of [...bases]) {
    add(stripMonthCode(s));
  }

  return bases;
}

/**
 * 依代號查找商品規格：依序嘗試 {@link normalizeSymbolCandidates} 產生的候選，
 * 第一個對到已知規格的就回傳；全部落空回傳 undefined（呼叫端 fallback 用價差防呆，
 * 但不得靜默——見 `lib/tradeForm.ts` 與匯入流程的「未對到規格」提示）。
 */
export function findInstrument(symbol: string, instruments: Instrument[] = INSTRUMENTS): Instrument | undefined {
  for (const candidate of normalizeSymbolCandidates(symbol)) {
    const hit = instruments.find((i) => i.symbol === candidate);
    if (hit) return hit;
  }
  return undefined;
}
