import { etfSummary, twd, type Lot } from '@/lib/etf';
import type { buildCalendar } from '@/lib/metrics';

type Investment = Lot & { date: string; sym: string };

/** 依買進日彙整含費成本，不以今天的參考價回推歷史損益。與交易版共用月曆日期及週次。 */
export function etfCalendar(calendar: ReturnType<typeof buildCalendar>, trades: readonly Investment[]) {
  const month = calendar.summary.month;
  const lots = trades.filter(t => t.date.startsWith(month + '-'));
  const dates = new Map<number, Investment[]>();
  for (const lot of lots) {
    const day = Number(lot.date.slice(-2));
    const dayLots = dates.get(day);
    if (dayLots) dayLots.push(lot);
    else dates.set(day, [lot]);
  }
  const weeks = calendar.weeks.map(week => etfSummary(week.cells.flatMap(({ day }) => day ? dates.get(day) ?? [] : [])));
  let cents = 0;
  const daily: (number | null)[] = [];
  const points = calendar.cells.flatMap(({ day }) => {
    if (!day) return [];
    const dayLots = dates.get(day);
    const cost = dayLots ? etfSummary(dayLots).cost : null;
    daily.push(cost);
    cents += Math.round((cost ?? 0) * 100);
    return [{ day, value: cents / 100 }];
  });
  return {
    ...etfSummary(lots), funds: new Set(lots.map(t => t.sym)).size, days: dates.size,
    weeks, daily, points,
  };
}

/** 只有小格內略去單位，選取後及讀屏使用完整新台幣數字。 */
export function compactCost(amount: number) {
  if (amount < 1000) return String(Math.round(amount));
  const divisor = amount >= 1e6 ? 1e6 : 1e3;
  return Number((amount / divisor).toFixed(amount >= divisor * 100 ? 0 : 1)) + (divisor === 1e6 ? 'M' : 'k');
}

export function costLabel(amount: number, showCents: boolean) {
  return twd(amount, showCents ? 2 : 0);
}

export function shareLabel(quantity: number, zh: boolean) {
  const unit = zh ? '股' : quantity === 1 ? 'share' : 'shares';
  return quantity.toLocaleString('en-US') + ' ' + unit;
}
