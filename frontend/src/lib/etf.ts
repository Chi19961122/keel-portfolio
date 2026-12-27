import type { Trade } from '@/types/trade';
import funds from './etfs.json';

// Only the fund codes and names identify listed products. Prices are illustrative.
export const ETFS: readonly Readonly<(typeof funds)[number]>[] = funds;
const byCode = new Map(ETFS.map(fund => [fund.symbol, fund]));

export function etfName(symbol: string, lang: 'zh' | 'en'): string {
  return byCode.get(symbol)?.[lang] ?? symbol;
}

const amounts = new Map<number, Intl.NumberFormat>();
export function twd(value: number, digits = 0): string {
  const precision = Math.max(0, Math.min(2, digits));
  let formatter = amounts.get(precision);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: precision, maximumFractionDigits: precision,
    });
    amounts.set(precision, formatter);
  }
  const magnitude = formatter.format(Math.abs(value));
  return (value < 0 && /[1-9]/.test(magnitude) ? '-' : '') + 'NT$' + magnitude;
}

export type Lot = Pick<Trade, 'entry' | 'exit' | 'qty' | 'charges'>;
export function etfSummary(trades: readonly Lot[]) {
  // The read model uses 'exit' for the common reference quote, never a sale.
  // Sum integer cents before rounding for display. Each order incurs its fee just once.
  let cost = 0, value = 0, shares = 0;
  for (const { entry, exit, qty, charges } of trades) {
    cost += Math.round(entry * 100) * qty + Math.round((charges ?? 0) * 100);
    value += Math.round(exit * 100) * qty;
    shares += qty;
  }
  return {
    cost: cost / 100, value: value / 100, pnl: (value - cost) / 100,
    returnPct: cost > 0 ? (value - cost) * 100 / cost : null, shares, count: trades.length,
  };
}

export function holdingsByFund(trades: readonly Trade[]) {
  const groups = new Map<string, Trade[]>();
  for (const trade of trades) {
    const lots = groups.get(trade.sym);
    if (lots) lots.push(trade);
    else groups.set(trade.sym, [trade]);
  }
  const portfolio = etfSummary(trades);
  return Array.from(groups, ([symbol, lots]) => {
    const summary = etfSummary(lots);
    return {
      ...summary, symbol, price: lots[0].exit,
      averageCost: summary.shares ? summary.cost / summary.shares : 0,
      weight: portfolio.value ? summary.value * 100 / portfolio.value : 0,
    };
  }).sort((a, b) => b.value - a.value || a.symbol.localeCompare(b.symbol));
}

/** Include intervening months without a purchase so a gap does not disappear. */
export function monthlyPurchases(trades: readonly Trade[]) {
  const buckets = new Map<string, Trade[]>();
  for (const trade of trades) {
    const key = trade.date.slice(0, 7);
    const group = buckets.get(key);
    if (group) group.push(trade);
    else buckets.set(key, [trade]);
  }
  const months = Array.from(buckets.keys()).sort();
  const result = [];
  if (!months.length) return [];
  const cursor = new Date(months[0] + '-01T00:00:00Z');
  const end = new Date(months[months.length - 1] + '-01T00:00:00Z');
  while (cursor <= end) {
    const month = cursor.toISOString().slice(0, 7);
    const lots = buckets.get(month) ?? [];
    result.push({ month, ...etfSummary(lots), lots });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return result;
}
