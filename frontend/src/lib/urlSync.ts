import {
  PAGE_STATE_DEFAULTS,
  buildEntryState,
  buildUrlFromState,
  parseLocation,
  routeFromPageState,
  type PageState,
  type RouteState,
} from './route';

/**
 * 網址 ↔ store 的同步控制器（不依賴 React；設計見 docs/plans/2026-11-url-routing.md 原則 3–7）。
 *
 * 唯一不變量：每個同步處理函式返回後，目前網址（pathname＋search）等於 buildUrl(store)。
 * 整個控制器沒有任何非同步步驟：不 await、不呼叫守衛、不用 history.back()／go()。
 * 「同步層寫入中」旗標只是同步旗標：同步層自己寫 store 時，store→網址的訂閱者不寫網址，
 * 處理函式返回前用至多一次 replace 收斂。
 */

/** 控制器看得到的 ui store 狀態（頁面級欄位＋整頁筆記是否開著，後者不參與網址）。 */
export type UrlSyncUiState = PageState & { journalPageTrade: unknown };

export interface UrlSyncUi {
  getState(): UrlSyncUiState;
  subscribe(listener: (state: UrlSyncUiState, prev: UrlSyncUiState) => void): () => void;
  /** 同步寫頁面級欄位並清掉 journalPageTrade（不問守衛）。 */
  applyRoute(route: RouteState): void;
  /** 頁面級欄位與 journalPageTrade 重設為預設值。 */
  resetPageState(): void;
}

export interface UrlSyncDeps {
  history: Pick<History, 'state' | 'pushState' | 'replaceState'>;
  location: Pick<Location, 'pathname' | 'search'>;
  ui: UrlSyncUi;
  auth: {
    isAuthenticated(): boolean;
    subscribe(listener: (isAuthenticated: boolean) => void): () => void;
  };
}

export interface UrlSyncController {
  /** 已登入時同步 hydrate，之後訂閱兩個 store。須在首次渲染前呼叫。 */
  start(): void;
  /** window 的 popstate 事件處理。 */
  handlePopState(): void;
  dispose(): void;
}

const PAGE_KEYS = Object.keys(PAGE_STATE_DEFAULTS) as (keyof PageState)[];

const isDayPath = (url: string) => url.startsWith('/day/');
const pathOf = (url: string) => url.split('?')[0];

export function createUrlSync(deps: UrlSyncDeps): UrlSyncController {
  const { history, location, ui, auth } = deps;
  let authed = auth.isAuthenticated();
  let syncing = false;
  let unsubscribes: Array<() => void> = [];

  const currentUrl = () => location.pathname + location.search;
  const storeUrl = () => buildUrlFromState(ui.getState());

  /** replace 一律沿用目前紀錄的 state（原則 7）。 */
  const replaceTo = (url: string) => history.replaceState(history.state, '', url);

  /** 收斂：store 推導的網址與目前網址不同就一次 replace。 */
  function converge() {
    const target = storeUrl();
    if (currentUrl() !== target) replaceTo(target);
  }

  /** 網址 → store（hydrate 與 popstate 共用）。呼叫端須已設起 syncing。 */
  function applyCurrentLocation() {
    // 目標等於 buildUrl(store)（含只差 hash 的 popstate）→ 不做事。
    if (currentUrl() === storeUrl()) return;
    ui.applyRoute(parseLocation(location.pathname, location.search, history.state));
    converge();
  }

  function withSyncing(fn: () => void) {
    syncing = true;
    try {
      fn();
    } finally {
      syncing = false;
    }
  }

  /** store → 網址（只處理 app 內發起的頁面級欄位變動）。 */
  function onUiChange(state: UrlSyncUiState, prev: UrlSyncUiState) {
    if (!authed || syncing) return;
    if (PAGE_KEYS.every((k) => state[k] === prev[k])) return;
    const target = buildUrlFromState(state);
    const cur = currentUrl();
    if (target === cur) return;
    // pathname 變了就 push；例外：/day/… → /day/…（翻日）用 replace；只有 search 變也 replace。
    if (pathOf(target) === location.pathname || (isDayPath(cur) && isDayPath(target))) {
      replaceTo(target);
    } else {
      history.pushState(buildEntryState(routeFromPageState(state)), '', target);
    }
  }

  function onAuthChange(isAuthenticated: boolean) {
    if (isAuthenticated === authed) return;
    if (!isAuthenticated) {
      // 先記下「未登入」，之後 ui 訂閱者看到未登入就不動作（不變量 1、3）。
      authed = false;
      withSyncing(() => {
        ui.resetPageState();
        if (currentUrl() !== '/') replaceTo('/');
      });
      return;
    }
    // 登入：網址是權威。先重設、再用當下網址 hydrate，最後才切成已登入（push 次數 0）。
    withSyncing(() => {
      ui.resetPageState();
      applyCurrentLocation();
    });
    authed = true;
  }

  return {
    start() {
      if (authed) withSyncing(applyCurrentLocation);
      unsubscribes = [ui.subscribe(onUiChange), auth.subscribe(onAuthChange)];
    },
    handlePopState() {
      if (!authed) return;
      withSyncing(applyCurrentLocation);
    },
    dispose() {
      unsubscribes.forEach((u) => u());
      unsubscribes = [];
    },
  };
}
