import { PORTFOLIO } from '@/lib/apiConfig';
import type { TabKey } from '@/store/uiStore';
import type { EquityRange } from './metrics';
import { today, todayISO } from './today';

/**
 * 網址 ↔ 頁面級狀態的純函式（設計見 docs/plans/2026-11-url-routing.md）。
 * 頁面級欄位包含分頁、當日頁、月曆月份、總覽區間、週報週一與行為分析範圍。
 * 整頁筆記與彈窗不進網址。新增頁面級狀態時必須同步加進這裡的 parseLocation／buildUrl 與測試。
 */

/** 分頁 → 路徑。`/` 是 Dashboard。 */
export const TAB_PATHS: Record<TabKey, string> = {
  dashboard: '/',
  tradelog: '/trades',
  calendar: '/calendar',
  journal: '/journal',
  reports: '/reports',
  funding: '/funding',
  settings: '/settings',
};

// 導覽、扇面、網址與當日頁返回來源共用同一份開放清單。
export const TAB_KEYS = (Object.keys(TAB_PATHS) as TabKey[]).filter(tab => !PORTFOLIO || tab !== 'funding');
const PATH_TABS = new Map<string, TabKey>(TAB_KEYS.map(tab => [TAB_PATHS[tab], tab]));

interface AnalysisPeriod {
  dashboardRange: EquityRange;
  /** 使用者明確選取的週一。null 表示動態「上週」。 */
  reviewWeek: string | null;
  reviewAllTime: boolean;
}

/** 只攜帶當頁非預設的分析期間。month 僅供月曆頁使用。 */
export interface RouteState extends Partial<AnalysisPeriod> {
  tab: TabKey;
  dayPageDate: string | null;
  month: string | null;
}

/** uiStore 裡會影響網址的欄位（頁面級欄位）。 */
export interface PageState extends AnalysisPeriod {
  tab: TabKey;
  dayPageDate: string | null;
  /** 月曆的絕對月份。null 表示尚未自動定位，跨月不改變已選的年月。 */
  calendarMonth: string | null;
}

/** 頁面級欄位的預設值（登入／登出時重設用）。 */
export const PAGE_STATE_DEFAULTS: PageState = {
  tab: 'dashboard',
  dayPageDate: null,
  calendarMonth: null,
  dashboardRange: 'all',
  reviewWeek: null,
  reviewAllTime: false,
};

/** 同步層 push 的瀏覽紀錄 state。`from` 只在 `/day/…` 帶，是 push 當下的分頁。 */
export interface HistoryEntryState {
  inApp: true;
  from?: TabKey;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** 這筆瀏覽紀錄是不是 app 內 push 的（state 為 null 或沒有 inApp 一律否）。 */
export function isInAppEntry(state: unknown): boolean {
  return isRecord(state) && state.inApp === true;
}

/** 當日頁的來源分頁：從紀錄 state 讀，缺值或不合法用 calendar。 */
export function readDayOrigin(state: unknown): TabKey {
  if (isRecord(state) && typeof state.from === 'string' && (TAB_KEYS as string[]).includes(state.from)) {
    return state.from as TabKey;
  }
  return 'calendar';
}

/** 同步層 push 時要寫進紀錄的 state。 */
export function buildEntryState(route: RouteState): HistoryEntryState {
  return route.dayPageDate !== null ? { inApp: true, from: route.tab } : { inApp: true };
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** `yyyy-MM-dd` 且是真實存在的日期。 */
export function isValidISODate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function isValidMonthKey(value: string): boolean {
  return MONTH_RE.test(value);
}

/** 相對本月的偏移 → 絕對月份 `YYYY-MM`（經 lib/today）。 */
export function monthKeyFromOffset(offset: number): string {
  const now = today();
  const total = now.getFullYear() * 12 + now.getMonth() + offset;
  const y = Math.floor(total / 12);
  const m = total - y * 12 + 1;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`;
}

/** 絕對月份 `YYYY-MM` → 相對本月的偏移（輸入須先通過 isValidMonthKey）。 */
export function monthOffsetFromKey(key: string): number {
  const [y, m] = key.split('-').map(Number);
  const now = today();
  return y * 12 + (m - 1) - (now.getFullYear() * 12 + now.getMonth());
}

const DASHBOARD_ROUTE: RouteState = { tab: 'dashboard', dayPageDate: null, month: null };

/**
 * 解析目前網址。不認得的輸入回退到 Dashboard（呼叫端負責把網址 replace 成正規形式）。
 * `/day/…` 的 `tab` 取自 historyState 的來源分頁（缺值／不合法 → calendar）；
 * 只有 `/calendar` 帶合法 `?month=` 才有 month，其他路徑的 `?month=` 一律忽略。
 */
export function parseLocation(pathname: string, search: string, historyState: unknown): RouteState {
  const path = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;

  if (path.startsWith('/day/')) {
    const date = path.slice('/day/'.length);
    if (isValidISODate(date)) {
      return { tab: readDayOrigin(historyState), dayPageDate: date, month: null };
    }
    return DASHBOARD_ROUTE;
  }

  const tab = PATH_TABS.get(path);
  if (!tab) return DASHBOARD_ROUTE;
  const params = new URLSearchParams(search);
  const route: RouteState = { tab, dayPageDate: null, month: null };
  if (tab === 'calendar') {
    const month = params.get('month');
    if (month && isValidMonthKey(month)) route.month = month;
  } else if (tab === 'dashboard') {
    const range = params.get('range');
    if (range === 'month' || range === 'quarter' || range === 'year') route.dashboardRange = range;
    else if (range && isValidMonthKey(range) && range >= '1000-01') route.dashboardRange = `month:${range}`;
  } else if (tab === 'reports') {
    const week = params.get('week');
    if (week && week >= '1000-01-01' && week <= todayISO() && isValidISODate(week) && new Date(week).getUTCDay() === 1) {
      route.reviewWeek = week;
    }
    if (params.get('behavior') === 'all') route.reviewAllTime = true;
  }
  return route;
}

/** 路由狀態 → 網址（pathname＋search）。 */
export function buildUrl(route: RouteState): string {
  if (route.dayPageDate !== null) return `/day/${route.dayPageDate}`;
  if (!TAB_KEYS.includes(route.tab)) return TAB_PATHS.dashboard;
  const path = TAB_PATHS[route.tab];
  const params = new URLSearchParams();
  if (route.tab === 'calendar' && route.month) params.set('month', route.month);
  if (route.tab === 'dashboard' && route.dashboardRange && route.dashboardRange !== 'all') {
    params.set('range', route.dashboardRange.replace(/^month:/, ''));
  }
  if (route.tab === 'reports') {
    if (route.reviewWeek) params.set('week', route.reviewWeek);
    if (route.reviewAllTime) params.set('behavior', 'all');
  }
  const search = params.toString();
  return search ? `${path}?${search}` : path;
}

/**
 * store 的頁面級欄位 → 路由狀態。
 * Calendar 頁月份一旦決定就帶 `?month=`。尚未決定時不帶，交給自動跳月。
 */
export function routeFromPageState(s: PageState): RouteState {
  const month = s.dayPageDate === null && s.tab === 'calendar' ? s.calendarMonth : null;
  const route: RouteState = { tab: s.tab, dayPageDate: s.dayPageDate, month };
  if (!s.dayPageDate) {
    if (s.tab === 'dashboard' && s.dashboardRange !== 'all') route.dashboardRange = s.dashboardRange;
    if (s.tab === 'reports' && s.reviewWeek) route.reviewWeek = s.reviewWeek;
    if (s.tab === 'reports' && s.reviewAllTime) route.reviewAllTime = true;
  }
  return route;
}

/** 文件裡的 `buildUrl(store)`：由 store 的頁面級欄位直接推導目前應有的網址。 */
export function buildUrlFromState(s: PageState): string {
  return buildUrl(routeFromPageState(s));
}

/**
 * `applyRoute` 的純函式部分：把解析後的路由套進 store 要寫的欄位。
 * 一律把整頁筆記關掉（popstate 的方向 A：不經守衛）；
 * 只有路由帶 month（= `/calendar?month=合法值`）才覆寫已選月份。
 */
export function routeToPatch(route: RouteState): Partial<AnalysisPeriod> & {
  tab: TabKey;
  dayPageDate: string | null;
  journalPageTrade: null;
  calendarMonth?: string;
} {
  const patch: ReturnType<typeof routeToPatch> = {
    tab: TAB_KEYS.includes(route.tab) ? route.tab : 'dashboard',
    dayPageDate: route.dayPageDate,
    journalPageTrade: null,
  };
  if (route.month !== null) patch.calendarMonth = route.month;
  if (!route.dayPageDate && route.tab === 'dashboard') patch.dashboardRange = route.dashboardRange ?? 'all';
  if (!route.dayPageDate && route.tab === 'reports') {
    patch.reviewWeek = route.reviewWeek ?? null;
    patch.reviewAllTime = route.reviewAllTime ?? false;
  }
  return patch;
}
