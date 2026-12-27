import type { Trade } from '@/types/trade';
import { isoInRange, type DateRange } from './dateRange';
import { isValidISODate } from './route';

const DEFAULT_KPIS = {
  netpnl: true, winrate: true, pf: true, avgwl: true, maxdd: true,
  balance: false, expectancy: false, streak: false, netCashflow: true,
};

export type KpiVisibility = typeof DEFAULT_KPIS;
interface WeekRead { from: string; accountIds: string[] }

export interface DashboardPreferences {
  showCents: boolean;
  kpiVisible: KpiVisibility;
  weeklyRead: WeekRead | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** 僅載入已知鍵；舊版、損壞或被瀏覽器拒絕的儲存都可用預設畫面。 */
export function parseDashboard(raw: string | null): DashboardPreferences {
  const result: DashboardPreferences = { kpiVisible: { ...DEFAULT_KPIS }, weeklyRead: null, showCents: false };
  if (!raw) return result;
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value)) return result;
    result.showCents = value.showCents === true;
    if (isRecord(value.kpiVisible)) {
      for (const key of Object.keys(DEFAULT_KPIS) as (keyof KpiVisibility)[]) {
        const flag = value.kpiVisible[key];
        if (typeof flag === 'boolean') result.kpiVisible[key] = flag;
      }
    }
    const read = value.weeklyRead;
    if (isRecord(read) && typeof read.from === 'string' && isValidISODate(read.from)
      && Array.isArray(read.accountIds) && read.accountIds.length
      && read.accountIds.every((id) => typeof id === 'string' && id.trim())) {
      result.weeklyRead = { from: read.from, accountIds: [...new Set<string>(read.accountIds)] };
    }
  } catch {
    // 保留預設值。
  }
  return result;
}

/** 當週有交易才有回顧。只看過其中一個帳戶時，其餘帳戶還能收到提醒。 */
export function unreadWeeklyAccounts(
  trades: Pick<Trade, 'accountId' | 'date'>[], range: DateRange, read: WeekRead | null,
): string[] {
  const seen = new Set(read?.from === range.from ? read.accountIds : []);
  const pending = new Set<string>();
  for (const trade of trades) {
    if (!seen.has(trade.accountId) && isoInRange(trade.date, range)) pending.add(trade.accountId);
  }
  return [...pending];
}

/** 同一週只合併實際看過的帳戶，換週即取代舊記錄。重複閱讀不必寫回。 */
export function markWeekRead(prev: WeekRead | null, from: string, ids: string[]): WeekRead | null {
  if (!ids.length) return prev;
  const current = prev?.from === from ? prev.accountIds : [];
  const merged = new Set([...current, ...ids]);
  return merged.size === current.length ? prev : { from, accountIds: [...merged] };
}
