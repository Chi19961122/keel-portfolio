import type { Trade, TradeSide } from '@/types/trade';
import { tradeInstant, tradeElapsedMs } from './tradeTime';
import type { TradeFormInput } from './tradeForm';

export type ImportIssue = 'header' | 'row' | 'sym' | 'qty' | 'side' | 'time' | 'date' | 'price' | 'charges' | 'pnl' | 'notes' | 'tags' | 'source' | 'amount';
export interface ImportRow {
  line: number;
  source: string;
  input: TradeFormInput;
}
export interface ImportReport {
  rows: ImportRow[];
  errors: Array<{ line: number; reason: ImportIssue }>;
}
export type MappedTrade = TradeFormInput & { destinationAccountId: string };

export function parseTradeSide(value: string): TradeSide | null {
  switch (value.trim().toLowerCase()) {
    case 'long': return 'Long';
    case 'short': return 'Short';
    default: return null;
  }
}

/** 不接受 Date 對 2/30 的自動進位。 */
export function validTradeDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validTradeInstant(value: string): boolean {
  const match = /^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.exec(value);
  if (!match || !validTradeDay(match[1])) return false;
  const year = new Date(value).getUTCFullYear();
  return year >= 1 && year <= 9999;
}

/** 兩個時刻各自合法，間隔也須符合 API 的非負 Int32 分鐘數。 */
export function validTradePeriod(openedAt?: string, closedAt?: string): boolean {
  if ((openedAt && !validTradeInstant(openedAt)) || (closedAt && !validTradeInstant(closedAt))) return false;
  if (!openedAt || !closedAt) return true;
  const elapsed = tradeElapsedMs(openedAt, closedAt);
  return elapsed >= 0 && elapsed <= 2147483647 * 60000;
}

export function initialDestinations(sources: string[], eligible: string[], selected: string): Map<string, string> {
  const accounts = new Set(eligible);
  const fallback = sources.length === 1 && accounts.has(selected) ? selected : '';
  return new Map(sources.map((source) => [source, accounts.has(source) ? source : fallback]));
}

function tradeKey(input: TradeFormInput | Trade, accountId: string) {
  return JSON.stringify([accountId, input.date, input.sym, input.side, input.qty, input.entry, input.exit]);
}

function instantKey(value: string) {
  const { time, micros } = tradeInstant(value);
  return `${time}.${micros}`;
}

/** 任一筆沒有時間時保守提示。兩側都知道的時間必須一致，完整起訖不可跨筆拼湊。 */
function rememberTime(group: Set<string>, input: TradeFormInput | Trade): boolean {
  const open = input.openedAt && instantKey(input.openedAt);
  const close = input.closedAt && instantKey(input.closedAt);
  let duplicate = group.has('untimed');
  if (open && close) {
    const pair = `pair:${open}:${close}`;
    duplicate ||= group.has(pair) || group.has('openOnly:' + open) || group.has('closeOnly:' + close);
    group.add(pair);
  } else if (open) {
    duplicate ||= group.has('open:' + open) || group.has('hasCloseOnly');
    group.add('openOnly:' + open).add('hasOpenOnly');
  } else if (close) {
    duplicate ||= group.has('close:' + close) || group.has('hasOpenOnly');
    group.add('closeOnly:' + close).add('hasCloseOnly');
  } else {
    duplicate = group.size > 0;
    group.add('untimed');
  }
  if (open) group.add('open:' + open);
  if (close) group.add('close:' + close);
  return duplicate;
}

/** 只索引本次預覽的帳戶與報價組合。疑似重複由使用者判斷是否匯入。 */
export function mapImportRows<T extends ImportRow>(rows: T[], mapping: Map<string, string>, existing: Trade[]) {
  const groups = new Map<string, Set<string>>();
  const times = rows.map(({ input, source }) => {
    const key = tradeKey(input, mapping.get(source) || source);
    const group = groups.get(key) ?? new Set<string>();
    groups.set(key, group);
    return group;
  });
  for (const trade of existing) {
    const group = groups.get(tradeKey(trade, trade.accountId));
    if (group) rememberTime(group, trade);
  }
  return rows.map((row, index) => {
    const destinationAccountId = mapping.get(row.source) ?? '';
    const input: MappedTrade = { ...row.input, destinationAccountId };
    return { ...row, input, duplicate: rememberTime(times[index], input) };
  });
}
