import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand/vanilla';
import { createUrlSync, type UrlSyncController } from './urlSync';
import { PAGE_STATE_DEFAULTS, buildUrlFromState, monthKeyFromOffset, routeToPatch, type PageState, type RouteState } from './route';
import { setTodayForTesting } from './today';

type Tab = PageState['tab'];
type Ui = PageState & { journalPageTrade: unknown };

/** 假 history：push／replace 同步生效；back()／forward() 依瀏覽器語意非同步，測試以 flush() 控制。 */
class FakeHistory {
  entries: { url: string; state: unknown }[] = [{ url: '/', state: null }];
  index = 0;
  pending: number[] = [];
  onPop: () => void = () => {};
  pushCount = 0;
  replaceCount = 0;
  get state() {
    return this.entries[this.index].state;
  }
  get length() {
    return this.entries.length;
  }
  pushState(state: unknown, _unused: string, url: string) {
    this.entries.splice(this.index + 1);
    this.entries.push({ url, state });
    this.index++;
    this.pushCount++;
  }
  replaceState(state: unknown, _unused: string, url: string) {
    this.entries[this.index] = { url, state };
    this.replaceCount++;
  }
  back() {
    this.pending.push(-1);
  }
  forward() {
    this.pending.push(1);
  }
  /** 套用一次待處理的 traversal 並派送 popstate。 */
  flush() {
    const d = this.pending.shift();
    if (d === undefined) return;
    this.index += d;
    this.onPop();
  }
  /** 模擬跳過連結產生的「只差 hash」紀錄：pathname／search 不變、state 為 null，並派送 popstate。 */
  hashNavigate() {
    const url = this.entries[this.index].url;
    this.entries.splice(this.index + 1);
    this.entries.push({ url, state: null });
    this.index++;
    this.onPop();
  }
  /** 把整個 history 重設成單一指定紀錄（模擬使用者直接開網址）。 */
  seed(url: string, state: unknown = null) {
    this.entries = [{ url, state }];
    this.index = 0;
  }
  get location() {
    const entryUrl = () => this.entries[this.index].url;
    return {
      get pathname() {
        return entryUrl().split('?')[0];
      },
      get search() {
        const q = entryUrl().split('?')[1];
        return q ? `?${q}` : '';
      },
    };
  }
  get url() {
    return this.entries[this.index].url;
  }
}

function makeUi() {
  const guard = vi.fn(async () => true);
  const store = createStore<Ui>()(() => ({ ...PAGE_STATE_DEFAULTS, journalPageTrade: null }));
  // 與 uiStore 同名 action 同語意（真正的 uiStore 在 node 環境載不起來；applyRoute 共用 routeToPatch）。
  // guard 只有真實 setTab 會呼叫；這裡的假 setTab 不呼叫它，用來斷言同步層從不碰守衛。
  const actions = {
    setTab: (tab: Tab) => store.setState({ tab, journalPageTrade: null, dayPageDate: null }),
    openDayPage: (d: string) => store.setState({ dayPageDate: d }),
    setMonthOffset: (o: number) => store.setState({ calendarMonth: monthKeyFromOffset(o) }),
    resolveAuto: (o: number) => store.setState({ calendarMonth: monthKeyFromOffset(o) }),
    openNote: () => store.setState({ journalPageTrade: { id: 't1' } }),
    closeNote: () => store.setState({ journalPageTrade: null }),
  };
  return { store, actions, guard };
}

function makeAuth(initial: boolean) {
  return createStore<{ isAuthenticated: boolean }>()(() => ({ isAuthenticated: initial }));
}

interface Harness {
  h: FakeHistory;
  ui: ReturnType<typeof makeUi>;
  authStore: ReturnType<typeof makeAuth>;
  ctrl: UrlSyncController;
  guard: ReturnType<typeof vi.fn>;
}

function setup(opts: { authed?: boolean; url?: string; state?: unknown } = {}): Harness {
  const h = new FakeHistory();
  if (opts.url) h.seed(opts.url, opts.state ?? null);
  const ui = makeUi();
  const authStore = makeAuth(opts.authed ?? true);
  const ctrl = createUrlSync({
    history: h as unknown as History,
    location: h.location as unknown as Location,
    ui: {
      getState: () => ui.store.getState(),
      subscribe: (l) => ui.store.subscribe(l),
      applyRoute: (route: RouteState) => ui.store.setState(routeToPatch(route)),
      resetPageState: () => ui.store.setState({ ...PAGE_STATE_DEFAULTS, journalPageTrade: null }),
    },
    auth: {
      isAuthenticated: () => authStore.getState().isAuthenticated,
      subscribe: (l) =>
        authStore.subscribe((s, p) => {
          if (s.isAuthenticated !== p.isAuthenticated) l(s.isAuthenticated);
        }),
    },
  });
  h.onPop = () => ctrl.handlePopState();
  ctrl.start();
  return { h, ui, authStore, ctrl, guard: ui.guard };
}

/** 不變量 3：目前網址等於 buildUrl(store)。 */
function expectInvariant(t: Harness) {
  const { pathname, search } = t.h.location;
  expect(pathname + search).toBe(buildUrlFromState(t.ui.store.getState()));
}

const writes = (t: Harness) => t.h.pushCount + t.h.replaceCount;

beforeEach(() => setTodayForTesting(new Date(2026, 10, 14)));
afterEach(() => setTodayForTesting(null));

describe('總覽與報表期間', () => {
  it('切期間只 replace，查某日後上頁回到原先的週次與行為範圍', () => {
    const t = setup({ url: '/?range=2026-08' });
    expect(t.ui.store.getState().dashboardRange).toBe('month:2026-08');
    t.ui.store.setState({ dashboardRange: 'quarter' });
    expect(t.h.url).toBe('/?range=quarter');
    expect(t.h.pushCount).toBe(0);
    t.ui.actions.setTab('reports');
    t.ui.store.setState({ reviewWeek: '2026-11-02', reviewAllTime: true });
    expect(t.h.url).toBe('/reports?week=2026-11-02&behavior=all');
    expect(t.h.pushCount).toBe(1);
    t.ui.actions.openDayPage('2026-11-05');
    expect(t.h.url).toBe('/day/2026-11-05');
    t.ui.store.setState({ reviewWeek: null, reviewAllTime: false, dashboardRange: 'all' });
    expectInvariant(t);
    t.h.back();
    t.h.flush();
    expect(t.ui.store.getState()).toMatchObject({ reviewWeek: '2026-11-02', reviewAllTime: true });
    expectInvariant(t);
    t.h.back();
    t.h.flush();
    expect(t.ui.store.getState().dashboardRange).toBe('quarter');
    expectInvariant(t);
    t.authStore.setState({ isAuthenticated: false });
    expect(t.ui.store.getState()).toMatchObject({ dashboardRange: 'all', reviewWeek: null, reviewAllTime: false });
    expectInvariant(t);
  });
});

describe('13 開、關整頁筆記', () => {
  it('history 筆數不變、沒有任何寫入', () => {
    const t = setup();
    const len = t.h.length;
    t.ui.actions.openNote();
    t.ui.actions.closeNote();
    expect(t.h.length).toBe(len);
    expect(writes(t)).toBe(0);
    expectInvariant(t);
  });
});

describe('14 筆記開著 popstate 到另一頁', () => {
  it('直接 applyRoute、不問守衛、不寫 history', () => {
    const t = setup();
    t.ui.actions.setTab('tradelog');
    t.ui.actions.setTab('calendar');
    t.ui.actions.openNote();
    const before = writes(t);
    t.h.back();
    t.h.flush();
    expect(t.ui.store.getState().tab).toBe('tradelog');
    expect(t.ui.store.getState().journalPageTrade).toBeNull();
    expect(t.guard).not.toHaveBeenCalled();
    expect(writes(t)).toBe(before);
    expectInvariant(t);
  });
});

describe('15 筆記開著只差 hash 的 popstate', () => {
  it('store 不變、筆記仍開、不寫 history', () => {
    const t = setup();
    t.ui.actions.setTab('reports');
    t.ui.actions.openNote();
    const before = t.ui.store.getState();
    const w = writes(t);
    t.h.hashNavigate();
    expect(t.ui.store.getState()).toBe(before);
    expect(t.ui.store.getState().journalPageTrade).not.toBeNull();
    expect(writes(t)).toBe(w);
    expectInvariant(t);
  });
});

describe('16 popstate 目標等於 store 推導的網址', () => {
  it('不寫 store、不寫 history', () => {
    const t = setup();
    t.ui.actions.setTab('tradelog');
    const before = t.ui.store.getState();
    const w = writes(t);
    t.h.onPop();
    expect(t.ui.store.getState()).toBe(before);
    expect(writes(t)).toBe(w);
    expectInvariant(t);
  });
});

describe('17 不正規網址 replace 成正規網址', () => {
  for (const [bad, canonical] of [
    ['/nope', '/'],
    ['/day/2026-13-40', '/'],
    ['/calendar?month=abc', '/calendar'],
    ['/trades?foo=1', '/trades'],
    ['/?resetToken=x', '/'],
  ] as const) {
    it(`${bad} -> ${canonical}`, () => {
      const t = setup({ url: bad });
      expect(t.h.url).toBe(canonical);
      expect(t.h.length).toBe(1);
      expect(t.h.pushCount).toBe(0);
      expectInvariant(t);
    });
  }
  it('popstate 到不正規網址同樣 replace、筆數不變', () => {
    const t = setup();
    t.ui.actions.setTab('tradelog');
    t.h.entries[0] = { url: '/nope', state: null };
    t.h.back();
    t.h.flush();
    expect(t.h.url).toBe('/');
    expect(t.h.length).toBe(2);
    expectInvariant(t);
  });
});

describe('18 月曆月份的寫入規則', () => {
  it('跨月後切走再回來，已選的月份與網址都不跟著偏移', () => {
    const t = setup({ url: '/calendar?month=2026-09' });
    setTodayForTesting(new Date(2027, 0, 1));
    expectInvariant(t);
    t.ui.actions.setTab('reports');
    t.ui.actions.setTab('calendar');
    expect(t.h.url).toBe('/calendar?month=2026-09');
    expectInvariant(t);
  });

  it('不帶月份的網址保留已選月份', () => {
    const t = setup();
    t.ui.actions.setMonthOffset(-3);
    t.ui.actions.setTab('settings');
    t.h.entries[0] = { url: '/trades', state: null };
    t.h.back();
    t.h.flush();
    expect(t.ui.store.getState().tab).toBe('tradelog');
    expect(t.ui.store.getState().calendarMonth).toBe('2026-08');
    expectInvariant(t);
  });
  it('/calendar?month=… 指定的年月優先', () => {
    const t = setup({ url: '/calendar?month=2026-05' });
    expect(t.ui.store.getState().calendarMonth).toBe('2026-05');
    expect(t.h.url).toBe('/calendar?month=2026-05');
    expectInvariant(t);
  });
  it('在 Calendar 頁自動跳月 -> replace 補 ?month=；在其他頁 -> 不寫網址', () => {
    const t = setup({ url: '/calendar' });
    expect(t.h.url).toBe('/calendar');
    t.ui.actions.resolveAuto(-4);
    expect(t.h.url).toBe('/calendar?month=2026-07');
    expect(t.h.length).toBe(1);
    expect(t.h.pushCount).toBe(0);
    expectInvariant(t);

    const d = setup();
    d.ui.actions.resolveAuto(-4);
    expect(d.h.url).toBe('/');
    expect(writes(d)).toBe(0);
    expectInvariant(d);
  });
});

describe('19 登入轉換', () => {
  it('登出重設並 replace 成 /；未登入不動作；登入以網址為權威且 push 0', () => {
    const t = setup();
    t.ui.actions.setTab('tradelog');
    t.ui.actions.setTab('reports');
    t.ui.actions.openNote();
    const pushes = t.h.pushCount;
    t.authStore.setState({ isAuthenticated: false });
    expect(t.ui.store.getState()).toMatchObject({ ...PAGE_STATE_DEFAULTS, journalPageTrade: null });
    expect(t.h.url).toBe('/');
    expect(t.h.pushCount).toBe(pushes);
    expectInvariant(t);

    // 未登入期間 store 變動不寫網址
    const w = writes(t);
    t.ui.actions.setTab('funding');
    expect(writes(t)).toBe(w);
    t.ui.actions.setTab('dashboard');

    // 未登入時按上一頁：網址變 /trades，同步層不改寫
    t.h.back();
    t.h.flush();
    expect(t.h.url).toBe('/trades');
    expect(writes(t)).toBe(w);

    // 登入：以當下網址為權威
    t.h.entries[t.h.index] = { url: '/reports', state: null };
    const p0 = t.h.pushCount;
    const r0 = t.h.replaceCount;
    t.authStore.setState({ isAuthenticated: true });
    expect(t.ui.store.getState().tab).toBe('reports');
    expect(t.h.url).toBe('/reports');
    expect(t.h.pushCount).toBe(p0);
    expect(t.h.replaceCount).toBe(r0);
    expectInvariant(t);
  });
  it('未登入啟動：同步層不動作、不改寫深連結', () => {
    const t = setup({ authed: false, url: '/reports?x=1' });
    expect(t.h.url).toBe('/reports?x=1');
    expect(writes(t)).toBe(0);
    t.authStore.setState({ isAuthenticated: true });
    expect(t.ui.store.getState().tab).toBe('reports');
    expect(t.h.url).toBe('/reports');
    expect(t.h.pushCount).toBe(0);
    expectInvariant(t);
  });
  it('登入時以 /calendar?month= 深連結 hydrate 且不 push', () => {
    const t = setup({ authed: false, url: '/calendar?month=2026-05' });
    t.authStore.setState({ isAuthenticated: true });
    expect(t.ui.store.getState().calendarMonth).toBe('2026-05');
    expect(t.h.pushCount).toBe(0);
    expectInvariant(t);
  });
});

describe('20 history.state 為 null 的紀錄收到 popstate', () => {
  it('不丟例外，行為同一般 popstate', () => {
    const t = setup();
    t.ui.actions.setTab('settings');
    t.h.entries[0] = { url: '/trades', state: null };
    t.h.back();
    expect(() => t.h.flush()).not.toThrow();
    expect(t.ui.store.getState().tab).toBe('tradelog');
    expectInvariant(t);
  });
});

describe('21 回到不帶月份的 /calendar 紀錄', () => {
  it('沒有 push，網址被 replace 成帶 ?month=', () => {
    const t = setup({ url: '/trades' });
    t.ui.actions.setMonthOffset(-2);
    t.ui.actions.setTab('settings');
    t.h.entries[0] = { url: '/calendar', state: null };
    const len = t.h.length;
    const p = t.h.pushCount;
    t.h.back();
    t.h.flush();
    expect(t.h.length).toBe(len);
    expect(t.h.pushCount).toBe(p);
    expect(t.h.url).toBe('/calendar?month=2026-09');
    expectInvariant(t);
  });
});

describe('22 push／replace 判斷', () => {
  it('分頁切換 push、翻日 replace、切月 replace、當日頁點導覽列 push', () => {
    const t = setup({ url: '/calendar?month=2026-11' });
    t.ui.actions.setTab('tradelog');
    expect([t.h.pushCount, t.h.replaceCount]).toEqual([1, 0]);
    t.ui.actions.setTab('calendar');
    expect([t.h.pushCount, t.h.replaceCount]).toEqual([2, 0]);
    expect(t.h.url).toBe('/calendar?month=2026-11');
    t.ui.actions.setMonthOffset(-1);
    expect([t.h.pushCount, t.h.replaceCount]).toEqual([2, 1]);
    expect(t.h.url).toBe('/calendar?month=2026-10');
    t.ui.actions.openDayPage('2026-10-05');
    expect([t.h.pushCount, t.h.replaceCount]).toEqual([3, 1]);
    t.ui.actions.openDayPage('2026-10-06');
    expect([t.h.pushCount, t.h.replaceCount]).toEqual([3, 2]);
    expect(t.h.url).toBe('/day/2026-10-06');
    t.ui.actions.setTab('calendar');
    expect([t.h.pushCount, t.h.replaceCount]).toEqual([4, 2]);
    expect(t.h.url).toBe('/calendar?month=2026-10');
    expectInvariant(t);
  });
});

describe('23 replace 沿用 state', () => {
  it('push 的當日頁翻日後 inApp 與來源仍在', () => {
    const t = setup();
    t.ui.actions.setTab('calendar');
    t.ui.actions.openDayPage('2026-05-10');
    expect(t.h.state).toEqual({ inApp: true, from: 'calendar' });
    t.ui.actions.openDayPage('2026-05-11');
    expect(t.h.url).toBe('/day/2026-05-11');
    expect(t.h.state).toEqual({ inApp: true, from: 'calendar' });
    expectInvariant(t);
  });
  it('hydrate 在 /day/A（state null）翻日後仍沒有 inApp', () => {
    const t = setup({ url: '/day/2026-05-10' });
    t.ui.actions.openDayPage('2026-05-11');
    expect(t.h.url).toBe('/day/2026-05-11');
    expect(t.h.state).toBeNull();
    expectInvariant(t);
  });
  it('切月 replace 也沿用 state', () => {
    const t = setup();
    t.ui.actions.setTab('calendar');
    t.ui.actions.setMonthOffset(-1);
    expect(t.h.state).toEqual({ inApp: true });
    expectInvariant(t);
  });
});

describe('24 來源分頁寫回 tab', () => {
  it('hydrate：state 來源 dashboard -> tab dashboard；null -> calendar', () => {
    const a = setup({ url: '/day/2026-05-11', state: { inApp: true, from: 'dashboard' } });
    expect(a.ui.store.getState().tab).toBe('dashboard');
    expectInvariant(a);
    const b = setup({ url: '/day/2026-05-11', state: null });
    expect(b.ui.store.getState().tab).toBe('calendar');
    expectInvariant(b);
  });
  it('popstate：同上', () => {
    const t = setup();
    t.ui.actions.setTab('journal');
    t.ui.actions.setTab('settings');
    t.h.entries[1] = { url: '/day/2026-05-11', state: { inApp: true, from: 'dashboard' } };
    t.h.back();
    t.h.flush();
    expect(t.ui.store.getState()).toMatchObject({ tab: 'dashboard', dayPageDate: '2026-05-11' });
    expectInvariant(t);
    t.h.entries[0] = { url: '/day/2026-05-12', state: null };
    t.h.back();
    t.h.flush();
    expect(t.ui.store.getState()).toMatchObject({ tab: 'calendar', dayPageDate: '2026-05-12' });
    expectInvariant(t);
  });
  it('tab 為 journal 時 openDayPage -> push 紀錄來源為 journal；上一頁再下一頁仍是 journal', () => {
    const t = setup();
    t.ui.actions.setTab('journal');
    t.ui.actions.openDayPage('2026-05-11');
    expect(t.h.state).toEqual({ inApp: true, from: 'journal' });
    t.h.back();
    t.h.flush();
    expect(t.ui.store.getState().tab).toBe('journal');
    t.h.forward();
    t.h.flush();
    expect(t.ui.store.getState()).toMatchObject({ tab: 'journal', dayPageDate: '2026-05-11' });
    expectInvariant(t);
  });
});

describe('其他', () => {
  it('Dashboard -> Trade Log -> Calendar，上一頁兩次回 Dashboard，下一頁一次到 Trade Log', () => {
    const t = setup();
    t.ui.actions.setTab('tradelog');
    t.ui.actions.setTab('calendar');
    t.h.back();
    t.h.flush();
    t.h.back();
    t.h.flush();
    expect(t.ui.store.getState().tab).toBe('dashboard');
    t.h.forward();
    t.h.flush();
    expect(t.ui.store.getState().tab).toBe('tradelog');
    expectInvariant(t);
  });
  it('已登入首次載入在 start() 內同步 hydrate', () => {
    const t = setup({ url: '/settings' });
    expect(t.ui.store.getState().tab).toBe('settings');
    expect(t.h.pushCount).toBe(0);
  });
});
