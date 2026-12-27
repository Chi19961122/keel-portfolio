import { currentYear } from './today';

// 同一批交易與圖表會重複用到少數幾種精度。只共用格式器，不快取金額或帳戶資料。
const formats = new Map<string, Intl.NumberFormat>();
function amount(value: number, max: number, min = 0) {
  const key = `${min}-${max}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.NumberFormat('en-US', { minimumFractionDigits: min, maximumFractionDigits: max });
    formats.set(key, format);
  }
  return format.format(Math.abs(value));
}

/**
 * 金額捨入的**單一權威**：一律「遠離 0」（-62.5 → -63、62.5 → 63）。
 *
 * 存在的理由是一個實際發生過的 bug：同一個月的合計在三個畫面顯示成三個數字
 * （儀表板 +$200、日曆加總 +$202、交易日誌逐筆加總 +$199）。其中一半來自
 * `Math.round(-62.5)` = **-62**（JS 的 .5 一律往 +∞），另一半來自 fmtMoney 的
 * 「絕對值捨入再補號」= **-63**。同一筆 -62.50 因此長成兩個數字。
 *
 * 財務慣例是遠離 0，也是 fmtMoney 原本的行為，所以收斂到這一邊。
 * **金額要變成整數時一律走這裡，不要各自呼叫 Math.round()** ——
 * Math.round 對負數是往 +∞，跟這裡不一致。
 *
 * 另一條同樣重要的規矩：**只在顯示層捨入，聚合一律用原值**。
 * 每日先捨入再讓使用者相加，誤差會逐日累積。
 */
export function roundMoney(n: number): number {
  return Math.sign(n) * Math.round(Math.abs(n));
}

/** 金額格式化：帶正負號的 $，例：+$1,234 / -$56。 */
export function fmtMoney(n: number, digits = 0): string {
  // 正負幾分也是真實盈虧，取整成 +$0 或 -$0 會看成持平。
  if (digits === 0 && n !== 0 && Math.abs(n) < 0.5) return fmtMoneyExact(n);
  const sign = n < 0 ? '-' : n > 0 ? '+' : '';
  return sign + '$' + amount(n, digits);
}

/** 餘額格式化：存量不是變動量，不帶正號（「+$50,345」讀起來像賺了）；負數保留負號。例：$50,345 / -$56。 */
export function fmtBalance(n: number, digits = 0): string {
  return (n < 0 ? '-' : '') + '$' + amount(n, digits);
}

/**
 * 極窄空間用的金額（手機日曆格約 46px）：省略 $ 與千分位，四捨五入達五位數後改用 k、M、B、T，最多六個字元。
 * 例：+64 / -120 / +1234 / +12k / +12.3k。
 * 選中日格或開啟分位偏好時最多七字元。超過時，四位數用 ≈ 標示取整，五位以上沿用縮寫。
 *
 * 存在的理由不是排版，是無障礙：手機日曆原本只用色相表達賺賠，
 * 獲利日與虧損日的亮度對比是 1.00——紅綠色盲與強光下資訊量歸零。
 * 放上金額後，顏色變成輔助而不是唯一載體。
 */
export function fmtCompactMoney(n: number, showCents = false): string {
  const sign = n < 0 ? '-' : n > 0 ? '+' : '';
  const abs = Math.abs(n);
  if (showCents && abs < 1000) {
    const amount = fmtMoneyExact(n).replace(/[$,]/g, '');
    if (amount.length <= 7) return amount;
  }
  if (showCents && !Number.isInteger(abs) && Math.round(abs) < 10_000) return '≈' + sign + Math.round(abs);
  if (abs > 0 && abs < 0.5) return sign + abs.toFixed(2);
  if (Math.round(abs) < 10_000) return sign + Math.round(abs);
  for (const [unit, suffix] of [[1e3, 'k'], [1e6, 'M'], [1e9, 'B'], [1e12, 'T']] as const) {
    const value = abs / unit;
    if (Math.round(value) >= 1000) continue;
    const compact = value >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
    return sign + compact + suffix;
  }
  return sign + abs.toExponential(0).replace('e+', 'e');
}

/**
 * 對帳用金額：**一律兩位小數**，例：-$62.50 / +$1,234.00。
 *
 * 使用者裁定「逐筆到分位、彙總取整」：
 * - **對帳面**（交易列表、當日明細）用這個——這些數字要拿去跟 prop firm 的結算單核，
 *   少了分位就核不了，而「看起來剛好整數」還會讓人以為真的是整數。
 * - **掃視面**（KPI、日曆格、週卡）用 <see cref="fmtMoney"/> 取整——一眼掃的地方要乾淨。
 *
 * 這不牴觸「同一個數字只有一種長相」：**同一個位置永遠同一種長相**，
 * 只是不同用途的位置粒度不同。
 */
export function fmtMoneyExact(n: number): string {
  const sign = n < 0 ? '-' : n > 0 ? '+' : '';
  return `${sign}$${amount(n, 2, 2)}`;
}

/** 總覽、報表共用精度偏好。只影響顯示，平均賺賠額為正的絕對值。 */
export function fmtSummary(n: number, showCents: boolean, kind: 'change' | 'balance' | 'average' = 'change'): string {
  const abs = Math.abs(n);
  if (abs > 0 && abs < 0.005) {
    // 總損益已到分，但除以交易筆數後的期望值仍可能不到半分。
    const sign = n < 0 ? '-' : kind === 'change' ? '+' : '';
    return sign + '<$0.01';
  }
  if (showCents || (abs > 0 && abs < (kind === 'average' ? 0.05 : 0.5))) {
    const exact = fmtMoneyExact(n);
    return kind === 'change' ? exact : exact.replace(/^\+/, '');
  }
  if (kind === 'average') return '$' + amount(n, 1, 1);
  return kind === 'balance' ? fmtBalance(n) : fmtMoney(n);
}

/** 百分比，1 位小數。 */
export function fmtPct(n: number, digits = 1): string {
  return n.toFixed(digits) + '%';
}

const MONTHS_EN_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * ISO 日期 → 簡短顯示。同年省略年份（en: "Jul 3"；zh: "7/3"）；
 * 跨年補上年份（en: "Jul 3, 2025"；zh: "2025/7/3"，與 fmtFullDate 同寫法），
 * 否則去年的交易看起來像今年的。「今年」經 lib/today 取得（測試可注入）。
 */
export function fmtShortDate(iso: string, lang: 'en' | 'zh'): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (y !== currentYear()) return fmtFullDate(iso, lang);
  return lang === 'zh' ? `${m}/${d}` : `${MONTHS_EN_SHORT[(m || 1) - 1]} ${d}`;
}

/** ISO 日期 → 完整顯示（en: "Jul 3, 2026"；zh: "2026/7/3"）。 */
export function fmtFullDate(iso: string, lang: 'en' | 'zh'): string {
  const [y, m, d] = iso.split('-').map(Number);
  return lang === 'zh' ? `${y}/${m}/${d}` : `${MONTHS_EN_SHORT[(m || 1) - 1]} ${d}, ${y}`;
}

const MONTHS_EN_FULL = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** 月份標題（en: "July 2026"；zh: "2026年7月"）。month 為 0-based。 */
export function fmtMonthYear(year: number, month: number, lang: 'en' | 'zh'): string {
  return lang === 'zh' ? `${year}年${month + 1}月` : `${MONTHS_EN_FULL[month]} ${year}`;
}
