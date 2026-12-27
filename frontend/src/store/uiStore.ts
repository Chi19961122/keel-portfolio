import { create } from 'zustand';
import type { Account, Platform, Trade, TradeTimeField } from '@/types/trade';
import type { Lang } from '@/i18n';
import i18n, { LANGS } from '@/i18n';
import { PORTFOLIO } from '@/lib/apiConfig';
import { markWeekRead, parseDashboard, type DashboardPreferences, type KpiVisibility } from '@/lib/dashboardPreferences';
import { resolveAccountIds } from '@/lib/accountScope';
import { monthKeyFromOffset, PAGE_STATE_DEFAULTS, routeToPatch, TAB_KEYS, type PageState, type RouteState } from '@/lib/route';

export type Theme = 'dark' | 'light';

export type TabKey = 'dashboard' | 'tradelog' | 'calendar' | 'journal' | 'reports' | 'funding' | 'settings';

import { strategies as DEFAULT_TAGS } from '@/lib/strategy';

export type { KpiVisibility } from '@/lib/dashboardPreferences';

/** mock 模式的預設 prop firm／帳號（結構與後端 Migration0019 seed 一致：5 家 firm、7 個帳號）。 */
const DEFAULT_PLATFORMS: Platform[] = [
  {
    id: 'pf-apex',
    name: 'Apex Trader Funding',
    accounts: [
      { id: 'ac-apex-50k', name: 'Apex 50K #1', planSize: 50000, stage: 'Funded', status: 'Active', openedOn: '2026-02-10' },
      { id: 'ac-apex-100k', name: 'Apex 100K #2', planSize: 100000, stage: 'Evaluation', status: 'Blown', openedOn: '2026-03-05' },
    ],
  },
  {
    id: 'pf-topstep',
    name: 'Topstep',
    accounts: [
      { id: 'ac-topstep-50k', name: 'Topstep 50K Combine', planSize: 50000, stage: 'Evaluation', status: 'Passed', openedOn: '2026-03-20' },
      { id: 'ac-topstep-150k', name: 'Topstep 150K Express', planSize: 150000, stage: 'Funded', status: 'Active', openedOn: '2026-04-01' },
    ],
  },
  {
    id: 'pf-mffu',
    name: 'Maple Funds',
    accounts: [
      { id: 'ac-mffu-100k', name: 'MFFU 100K Starter', planSize: 100000, stage: 'Evaluation', status: 'Active', openedOn: '2026-05-10' },
    ],
  },
  {
    id: 'pf-tradeify',
    name: 'Tradeify',
    accounts: [
      { id: 'ac-tradeify-150k', name: 'Tradeify 150K Advanced', planSize: 150000, stage: 'Funded', status: 'Active', openedOn: '2026-05-20' },
    ],
  },
  {
    id: 'pf-lucid',
    name: 'Lucid Trading',
    accounts: [
      { id: 'ac-lucid-50k', name: 'Lucid 50K Eval', planSize: 50000, stage: 'Evaluation', status: 'Blown', openedOn: '2026-06-08' },
    ],
  },
];

/** 平台 / 帳戶示範名稱的中文對照。 */
export const NAME_TRANSLATIONS: Record<string, string> = PORTFOLIO ? {
  'Market Core': '市值核心',
  'Dividend Plan': '股息組合',
  'Long-term': '長期投資',
  Income: '收益配置',
} : {
  'Apex Trader Funding': 'Apex 資助交易',
  Topstep: 'Topstep',
  'Maple Funds': 'Maple Funds',
  Tradeify: 'Tradeify',
  'Lucid Trading': 'Lucid 交易',
  'Apex 50K #1': 'Apex 5萬 #1',
  'Apex 100K #2': 'Apex 10萬 #2',
  'Topstep 50K Combine': 'Topstep 5萬考核',
  'Topstep 150K Express': 'Topstep 15萬快速',
  'MFFU 100K Starter': 'MFFU 10萬入門',
  'Tradeify 150K Advanced': 'Tradeify 15萬進階',
  'Lucid 50K Eval': 'Lucid 5萬考核',
};

interface UiState extends DashboardPreferences, PageState {
  theme: Theme;
  lang: Lang;
  platforms: Platform[];
  activeAccountIds: string[];
  /** 帳戶切換器是否列出「未勾選的封存帳戶」（純 UI 偏好；已勾選的封存帳戶永遠列出，才看得出它在計入）。 */
  showArchivedAccounts: boolean;
  setDashboardRange: (range: PageState['dashboardRange']) => void;
  openMonthOverview: (month: string) => void;
  setReviewPeriod: (week: string | null, allTime: boolean) => void;
  tagsList: string[];
  /** 登入者重新載入設定或登出後，舊的寫入回應不得再更新畫面。 */
  settingsVersion: number;
  /** 整頁 Journal 目前編輯的交易（null 代表未開啟整頁模式）。 */
  journalPageTrade: Trade | null;
  /**
   * 整頁 Journal 掛載時登記進來的「離開前先問」判準（= JournalEditorHandle.requestClose）。
   * 用途：`setTab`／`openJournalPage` 這類會在 journalPageTrade 非 null 時把它蓋掉／清空的
   * 動作，本身跟 JournalPage 不同一棵元件樹（觸發者是 Topbar 的分頁鈕／提醒鈴鐺），
   * 沒有這個註冊點就攔不到——同一份判準（沿用 JournalEditor.requestClose），只是多開一個
   * 呼叫入口，不是另創規則。null 代表目前沒有整頁 Journal 掛載，或還沒完成註冊。
   */
  journalPageGuard: (() => Promise<boolean>) | null;
  /** 月曆點選的完整日期，與當日頁翻日分開。 */
  calendarSelectedDate: string | null;
  /** 首頁每月最後一次主動選取的日期。月份瀏覽和其他頁籤不會抹掉它。 */
  overviewDays: Record<string, string>;
  overviewGrid: boolean;
  setOverviewGrid: (grid: boolean) => void;
  overviewHidden: boolean;
  toggleOverviewHidden: () => void;
  selectOverviewDate: (date: string) => void;
  selectCalendarDate: (date: string) => void;
  /** 每日總結編輯器目前的日期（ISO；null 代表未開啟）。 */
  dailySummaryDate: string | null;
  /** 從日記搜尋點進每日總結時使用，關閉或登出即清除。 */
  dailyMarkerQuery?: string;
  /** 只記本次登入主動補寫的日子，不持久化內容或搜尋詞。 */
  journalWritingDate: string | null;
  setJournalWritingDate: (date: string | null) => void;
  /** 新增/編輯交易 modal 是否開啟（全域，供頁首捷徑與 TradeLog 共用）。 */
  tradeModalOpen: boolean;
  /** 交易 modal 目前編輯的交易（null 為新增模式）。 */
  tradeModalEditing: Trade | null;
  tradeModalDate: string | null;
  tradeModalFocus: TradeTimeField | null;
  /** 單筆交易 Journal（緊湊 modal／手機 sheet）目前開啟的交易；null 代表未開啟。
   * 全域化（原僅 TradeLog 內部 state）：AddEditTradeModal 編輯模式的「開啟日誌」鈕
   * 需要跨元件切換到同一份 Journal 彈窗。 */
  journalModal: { trade: Trade; focus?: 'notes' } | null;

  setTab: (tab: TabKey) => void;
  openJournalPage: (trade: Trade) => void;
  closeJournalPage: () => void;
  setJournalPageGuard: (guard: (() => Promise<boolean>) | null) => void;
  openJournalModal: (trade: Trade, focus?: 'notes') => void;
  closeJournalModal: () => void;
  openDayPage: (date: string) => void;
  closeDayPage: () => void;
  /** 網址 → store（URL 同步層用）：同步寫頁面級欄位並關閉整頁筆記，不問守衛（見 lib/urlSync.ts）。 */
  applyRoute: (route: RouteState) => void;
  /** 頁面級欄位與整頁筆記重設為預設值（登入／登出時 URL 同步層用）。 */
  resetPageState: () => void;
  openDailySummary: (date: string, markerQuery?: string) => void;
  closeDailySummary: () => void;
  openTradeModal: (editing?: Trade | null, date?: string | null, focus?: TradeTimeField) => void;
  closeTradeModal: () => void;
  toggleTheme: () => void;
  toggleLang: () => void;
  setActiveAccountIds: (ids: string[]) => void;
  toggleAccount: (id: string) => void;
  setShowArchivedAccounts: (show: boolean) => void;
  toggleKpi: (key: keyof KpiVisibility) => void;
  toggleCents: () => void;
  markWeeklyRead: (from: string, accountIds: string[]) => void;
  /** 使用者手動切月：同時視為「已決定」，之後不再自動跳月。 */
  setMonthOffset: (offset: number) => void;
  /** 自動決定預設月份（只由 useAutoMonthOffset 呼叫一次）。 */
  resolveAutoMonthOffset: (offset: number) => void;

  // 設定維護（Settings 頁 + API 同步共用）
  setSettings: (data: {
    platforms: Platform[];
    tags: string[];
  }, preferred: string[], dashboard?: DashboardPreferences) => void;
  addPlatform: (platform: Platform) => void;
  removePlatform: (id: string) => void;
  renamePlatform: (id: string, name: string) => void;
  addAccount: (platformId: string, account: Account) => void;
  removeAccount: (id: string) => void;
  /** 更新帳戶名稱、prop firm 欄位（方案大小／階段／狀態／開戶日）與封存時間；未帶的欄位維持原值。 */
  updateAccount: (id: string, patch: Partial<Pick<Account, 'name' | 'planSize' | 'stage' | 'status' | 'openedOn' | 'archivedAt'>>) => void;
  addTag: (tag: string) => void;
  mergeTags: (tags: string[]) => void;
  removeTag: (tag: string) => void;
}

/** 主題偏好的 localStorage key；public/theme-init.js 的防閃爍腳本硬寫同一字串，改名要兩處一起改。 */
const THEME_KEY = 'chi_theme';

/**
 * 語言偏好的 localStorage key。
 * 刻意**不**進 public/theme-init.js：那支腳本是為了避免首屏配色閃爍才必須在繪製前執行，
 * 而語言影響的是文字內容、由 React 首次渲染時決定，塞進去只會把那條關鍵路徑弄複雜。
 */
const LANG_KEY = 'chi_lang';

/**
 * 讀 localStorage；無痕模式／停用 cookie 等情境存取會直接 throw。
 * 這裡吞掉例外回 null，讓偏好退回預設值——讀不到偏好不該讓整個 store 模組初始化失敗、整頁白畫面。
 */
function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** 寫 localStorage；同上，寫不進去就只是這次偏好不留存，不該讓切換動作炸掉。 */
function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 無痕模式等情境寫不進去，維持本次 session 內有效即可 */
  }
}

/** 讀取已儲存的主題偏好；無值或無效值時回到日輪日景。 */
function loadStoredTheme(): Theme {
  return readStored(THEME_KEY) === 'dark' ? 'dark' : 'light';
}

/** 手動選擇永遠優先。首次瀏覽公開版時，中文瀏覽器使用繁中。 */
function loadStoredLang(): Lang {
  const stored = readStored(LANG_KEY);
  if (LANGS.includes(stored as Lang)) return stored as Lang;
  return PORTFOLIO && navigator.language.toLowerCase().startsWith('zh') ? 'zh-Hant' : 'en';
}

function applyTheme(theme: Theme) {
  document.documentElement.setAttribute('data-theme', theme);
}

const initialTheme = loadStoredTheme();
applyTheme(initialTheme);

function applyLang(lang: Lang) {
  void i18n.changeLanguage(lang);
  document.documentElement.setAttribute('lang', lang);
}

const initialLang = loadStoredLang();
applyLang(initialLang);

export const useUiStore = create<UiState>((set, get) => ({
  ...PAGE_STATE_DEFAULTS,
  theme: initialTheme,
  lang: initialLang,
  platforms: PORTFOLIO ? [] : DEFAULT_PLATFORMS,
  activeAccountIds: PORTFOLIO ? [] : ['ac-apex-50k'],
  showArchivedAccounts: false,
  ...parseDashboard(null),
  tagsList: PORTFOLIO ? [] : [...DEFAULT_TAGS],
  settingsVersion: 0,
  journalPageTrade: null,
  journalPageGuard: null,
  calendarSelectedDate: null,
  overviewDays: {},
  overviewGrid: readStored('keel_grid') === '1',
  setOverviewGrid: (overviewGrid) => {
    writeStored('keel_grid', overviewGrid ? '1' : '0');
    set({ overviewGrid });
  },
  overviewHidden: false,
  toggleOverviewHidden: () => set((s) => ({ overviewHidden: !s.overviewHidden })),
  tradeModalDate: null, tradeModalFocus: null,
  dailySummaryDate: null,
  journalWritingDate: null,
  setJournalWritingDate: (journalWritingDate) => set({ journalWritingDate }),
  tradeModalOpen: false,
  tradeModalEditing: null,
  journalModal: null,

  // 切換分頁時一併關閉整頁 Journal，避免畫面卡在日記。
  //
  // 但「關閉整頁 Journal」跟 JournalModal 的關閉鈕一樣，得先讓 JournalPage 掛載的
  // JournalEditor 決定現在關掉安不安全（見 journalPageGuard 的說明）：有登記 guard
  // 就先問過，resolve true 才真的切頁。resolve false（未成功儲存或確認放棄）
  // 就留在原地，不能讓使用者點一下導覽列，日記就在背景無聲丟掉。
  //
  // 這條路徑成功時 journalPageTrade 會被清空，JournalPage 真的卸載——guard 交給
  // JournalPage 自己的 cleanup effect 去清（見該檔），這裡不重複清，理由同 openJournalPage
  // 的註解：清錯地方會製造反方向的洞。
  setTab: (tab) => {
    if (!TAB_KEYS.includes(tab)) return;
    const { journalPageTrade, journalPageGuard } = get();
    if (journalPageTrade && journalPageGuard) {
      void journalPageGuard().then((ok) => {
        if (ok) set({ tab, journalPageTrade: null, dayPageDate: null });
      });
      return;
    }
    set({ tab, journalPageTrade: null, dayPageDate: null });
  },
  // 提醒鈴鐺可能在「已經開著另一筆交易的整頁 Journal」時，直接切去另一筆缺日記的交易
  // ——理由同上，同樣要先問過目前掛載的 JournalEditor。
  //
  // 不變量：只要 JournalPage 還掛載著，guard 就必須有效。這條路徑成功時只換
  // journalPageTrade。JournalPage 保留並以新交易 id 重新掛載 JournalEditor，
  // 守衛閉包透過 editorRef.current 讀取目前的 handle，因此不能提早清空。
  // 之前踩過這個坑：換交易「成功放行」當下把 guard 清掉，頁面明明還開著，
  // 之後的 setTab／openJournalPage 就全部繞過攔截，回到補丁前的行為。
  openJournalPage: (trade) => {
    const { journalPageTrade, journalPageGuard } = get();
    if (journalPageTrade && journalPageGuard) {
      void journalPageGuard().then((ok) => {
        if (ok) set({ journalPageTrade: trade });
      });
      return;
    }
    set({ journalPageTrade: trade });
  },
  // 由 JournalPage 的「返回」鈕呼叫，走的是它自己的 attemptClose（同 JournalModal 的
  // attemptClose 模式）——已經在那一層問過 requestClose，這裡不重複判斷。
  closeJournalPage: () => set({ journalPageTrade: null }),
  setJournalPageGuard: (guard) => set({ journalPageGuard: guard }),
  openJournalModal: (trade, focus) => set({ journalModal: { trade, focus } }),
  closeJournalModal: () => set({ journalModal: null }),
  // 當日頁不在原分頁之上疊層，而是取代分頁內容（App.tsx）；關閉即回到 `tab` 所指的來源分頁。
  selectOverviewDate: (date) => set((s) => ({
    calendarMonth: date.slice(0, 7),
    overviewDays: { ...s.overviewDays, [date.slice(0, 7)]: date },
  })),
  selectCalendarDate: (date) => set({ calendarSelectedDate: date }),
  openDayPage: (date) => set((s) => ({
    dayPageDate: date,
    ...(s.tab === 'calendar' && !s.dayPageDate ? { calendarSelectedDate: date } : {}),
  })),
  closeDayPage: () => set({ dayPageDate: null }),
  applyRoute: (route) => set((s) => ({
    ...routeToPatch(route),
    // 在當日頁重整後按上一頁，仍用原本的日期定位同月份月曆。
    ...(route.tab === 'calendar' && !route.dayPageDate && s.dayPageDate && !s.calendarSelectedDate
      ? { calendarSelectedDate: s.dayPageDate }
      : {}),
  })),
  resetPageState: () => set({
    ...parseDashboard(null),
    settingsVersion: get().settingsVersion + 1,
    ...PAGE_STATE_DEFAULTS, journalPageTrade: null, journalPageGuard: null,
    tradeModalDate: null, tradeModalFocus: null, calendarSelectedDate: null, overviewDays: {}, overviewHidden: false,
    journalModal: null, dailySummaryDate: null, dailyMarkerQuery: undefined, journalWritingDate: null, tradeModalOpen: false, tradeModalEditing: null,
  }),
  openDailySummary: (date, dailyMarkerQuery) => set({ dailySummaryDate: date, dailyMarkerQuery }),
  closeDailySummary: () => set({ dailySummaryDate: null, dailyMarkerQuery: undefined }),
  openTradeModal: (editing = null, date = null, focus) => set({
    tradeModalOpen: true, tradeModalEditing: editing, tradeModalDate: editing ? null : date,
    tradeModalFocus: editing && focus ? focus : null,
  }),
  closeTradeModal: () => set({ tradeModalOpen: false, tradeModalEditing: null, tradeModalDate: null, tradeModalFocus: null }),
  toggleTheme: () => {
    const theme = get().theme === 'dark' ? 'light' : 'dark';
    applyTheme(theme);
    writeStored(THEME_KEY, theme);
    set({ theme });
  },
  toggleLang: () => {
    const lang: Lang = get().lang === 'en' ? 'zh-Hant' : 'en';
    applyLang(lang);
    writeStored(LANG_KEY, lang);
    set({ lang });
  },
  setActiveAccountIds: (ids) => set({ activeAccountIds: ids.length ? ids : get().activeAccountIds }),
  toggleAccount: (id) => {
    const current = get().activeAccountIds;
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    // 至少保留一個選取
    set({ activeAccountIds: next.length ? next : current });
  },
  setShowArchivedAccounts: (show) => set({ showArchivedAccounts: show }),
  toggleKpi: (key) => set((s) => ({ kpiVisible: { ...s.kpiVisible, [key]: !s.kpiVisible[key] } })),
  toggleCents: () => set((s) => ({ showCents: !s.showCents })),
  markWeeklyRead: (from, ids) => set((s) => {
    const weeklyRead = markWeekRead(s.weeklyRead, from, ids);
    return weeklyRead === s.weeklyRead ? s : { weeklyRead };
  }),
  setMonthOffset: (offset) => set({ calendarMonth: monthKeyFromOffset(offset) }),
  setDashboardRange: (dashboardRange) => set({ dashboardRange }),
  openMonthOverview: (month) => {
    set({ dashboardRange: `month:${month}`, calendarMonth: month });
    get().setTab('dashboard');
  },
  setReviewPeriod: (reviewWeek, reviewAllTime) => set({ reviewWeek, reviewAllTime }),
  resolveAutoMonthOffset: (offset) => set((s) => s.calendarMonth ? s : { calendarMonth: monthKeyFromOffset(offset) }),

  setSettings: (data, preferred, dashboard = parseDashboard(null)) => set({
    ...dashboard,
    settingsVersion: get().settingsVersion + 1,
    platforms: data.platforms,
    tagsList: data.tags,
    // Give first-time visitors the complete allocation. Keep any deliberate local selection.
    activeAccountIds: PORTFOLIO && !preferred.length
      ? data.platforms.flatMap(p => p.accounts.filter(a => !a.archivedAt).map(a => a.id))
      : resolveAccountIds(data.platforms, preferred),
    showArchivedAccounts: false,
  }),
  addPlatform: (platform) => set((s) => ({ platforms: [...s.platforms, platform] })),
  removePlatform: (id) => {
    const platforms = get().platforms.filter((p) => p.id !== id);
    set({ platforms, activeAccountIds: resolveAccountIds(platforms, get().activeAccountIds) });
  },
  renamePlatform: (id, name) =>
    set((s) => ({
      platforms: s.platforms.map((p) => (p.id === id ? { ...p, name } : p)),
    })),
  addAccount: (platformId, account) =>
    set((s) => {
      const platforms = s.platforms.map((p) =>
        p.id === platformId ? { ...p, accounts: [...p.accounts, account] } : p,
      );
      return { platforms, activeAccountIds: resolveAccountIds(platforms, s.activeAccountIds) };
    }),
  updateAccount: (id, patch) =>
    set((s) => ({
      platforms: s.platforms.map((p) => ({
        ...p,
        accounts: p.accounts.map((a) => (a.id === id ? { ...a, ...patch } : a)),
      })),
    })),
  removeAccount: (id) => {
    const platforms = get().platforms.map((p) => ({
      ...p,
      accounts: p.accounts.filter((a) => a.id !== id),
    }));
    set({ platforms, activeAccountIds: resolveAccountIds(platforms, get().activeAccountIds) });
  },
  addTag: (tag) => get().mergeTags([tag]),
  mergeTags: (tags) => set((s) => ({ tagsList: [...new Set([...s.tagsList, ...tags])] })),
  removeTag: (tag) => set((s) => ({ tagsList: s.tagsList.filter((x) => x !== tag) })),
}));
