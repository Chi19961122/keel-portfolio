import { create } from 'zustand';
import { PUBLIC_DEMO } from '@/features/auth/publicDemo';
import { API_BASE_URL, PORTFOLIO } from '@/lib/apiConfig';
import { apiFetch, apiSession, bindApiSession, setUnauthorizedHandler } from '@/lib/apiClient';
import {
  AUTH_TOKEN_KEY, browserStorage, clearBrowserSession, readBrowserSession, saveBrowserSession,
  type AuthUser, type BrowserSession,
} from '@/lib/browserSession';
import { isDemoToken, readJwtPayload } from '@/lib/jwtClaims';
import { nextRefreshDelayMs, shouldRefreshOnLoad } from '@/lib/sessionRefresh';

export type { AuthUser } from '@/lib/browserSession';

const DEMO_USER: AuthUser = { name: 'Keel Demo', email: PUBLIC_DEMO.email };
let refreshTimer: ReturnType<typeof setTimeout> | null = null;
let attempt = 0;

function jwtExpMs(token: string | null): number {
  const exp = readJwtPayload(token)?.exp;
  return typeof exp === 'number' ? exp * 1000 : 0;
}

function sameOwner(a: string | null, b: string | null) {
  const sub = readJwtPayload(a)?.sub;
  return typeof sub === 'string' && !!sub && sub === readJwtPayload(b)?.sub;
}

function deriveName(email: string): string {
  const local = email.split('@')[0] ?? '';
  if (!local) return 'Trader';
  return local.charAt(0).toUpperCase() + local.slice(1);
}

/** 完成登入時才建立新的工作階段。換發和修改個人資料時沿用原來的儲存期限。 */
function beginSession(token: string | null, user: AuthUser, remember: boolean) {
  const session = saveBrowserSession(token, user, remember ? 'local' : 'session');
  bindApiSession(session);
  if (token) scheduleRefresh(token);
  return {
    user, isAuthenticated: true, loginError: null, sessionNotice: null,
    storageFallback: session.storage === 'memory' || (remember && session.storage !== 'local'),
  };
}

function initialState() {
  const saved = readBrowserSession(!!API_BASE_URL);
  if (!API_BASE_URL) {
    bindApiSession(saved);
    return { user: saved?.user ?? DEMO_USER, isAuthenticated: true };
  }
  if (saved && jwtExpMs(saved.token) > Date.now()
    && (!PORTFOLIO || (saved.storage === 'session' && isDemoToken(saved.token)))) {
    bindApiSession(saved);
    return { user: saved.user, isAuthenticated: true };
  }
  clearBrowserSession(saved);
  bindApiSession(null);
  return { user: null, isAuthenticated: false };
}

interface AuthState {
  user: AuthUser | null;
  isAuthenticated: boolean;
  sessionNotice: 'expired' | 'changed' | null;
  storageFallback: boolean;
  loginError: 'invalid' | 'unauthorized' | 'rateLimited' | 'server' | 'network' | null;
  login: (email: string, password: string, remember?: boolean) => Promise<boolean>;
  /**
   * 自助註冊（僅 API 模式）：成功即登入——沿用 login 的登入後處理
   * （寫回權杖／使用者、排定自動換發）。回傳結果碼供註冊頁分歧顯示：
   * 'ok'＝已註冊並登入；'conflict'＝email 已被使用（409）；
   * 'rateLimited'＝過於頻繁（429）；'error'＝驗證失敗或其他錯誤。
   */
  register: (
    displayName: string,
    email: string,
    password: string,
  ) => Promise<'ok' | 'conflict' | 'rateLimited' | 'error'>;
  logout: () => void;
  /** 更新自己的個人檔案（API 模式成功會換發新權杖）。 */
  updateProfile: (name: string, email: string) => Promise<'ok' | 'conflict' | 'forbidden' | 'rateLimited' | 'error'>;
  /**
   * 套用一組新權杖＋使用者到目前工作階段（僅 API 模式）。
   * 用於會 bump token 版本、使舊權杖立即失效的操作（例如本人改密碼）：
   * 把回應的新權杖寫回原儲存區並重排換發，當前裝置無感續用。
   */
  applySession: (token: string, user: AuthUser, started: BrowserSession | null) => boolean;
}

/**
 * 認證狀態。
 * - API 模式：需登入取得 JWT（一般 12 小時，「記住我」30 天且每次打開都續期）；已存且未過期則視為已登入，並自動換發。
 * - mock 模式：預設已登入（示範使用者），登出後任意帳密可再登入。
 */
export const useAuthStore = create<AuthState>((set, get) => ({
  ...initialState(),
  sessionNotice: null,
  storageFallback: false,
  loginError: null,

  login: async (email, password, remember = true) => {
    const request = ++attempt;
    const cleanEmail = email.trim();
    if (!cleanEmail || !password.trim()) {
      set({ loginError: 'invalid' });
      return false;
    }

    if (API_BASE_URL) {
      try {
        const res = await apiFetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail, password }),
        });
        if (request !== attempt) return false;
        if (res.ok === false) {
          const loginError = res.status === 429 ? 'rateLimited'
            : res.status >= 500 ? 'server' : 'unauthorized';
          set({ loginError });
          return false;
        }
        const data = (await res.json()) as { token: string; user: AuthUser };
        if (request !== attempt) return false;
        if (PORTFOLIO && !isDemoToken(data.token)) {
          set({ loginError: 'server' });
          return false;
        }
        set(beginSession(data.token, data.user, remember && !PORTFOLIO));
        return true;
      } catch {
        if (request === attempt) set({ loginError: 'network' });
        return false;
      }
    }

    // mock 模式：接受任意帳密
    const user: AuthUser = { name: deriveName(cleanEmail), email: cleanEmail };
    set(beginSession(null, user, remember));
    return true;
  },

  register: async (displayName, email, password) => {
    if (PORTFOLIO || !API_BASE_URL) return 'error';
    const request = ++attempt;
    const cleanName = displayName.trim();
    const cleanEmail = email.trim();
    if (!cleanName || !cleanEmail || !password) return 'error';

    try {
      const res = await apiFetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, password, displayName: cleanName }),
      });
      if (res.status === 409) return 'conflict';
      if (res.status === 429) return 'rateLimited';
      if (res.ok === false) return 'error';
      // 註冊即登入：回應與 login 相同（AuthViewModel）。沿用 login 成功路徑，
      // 註冊頁不設「記住我」，比照 login 表單預設（remember=true）寫入 localStorage。
      const data = (await res.json()) as { token: string; user: AuthUser };
      if (request !== attempt) return 'error';
      set(beginSession(data.token, data.user, true));
      return 'ok';
    } catch {
      return 'error';
    }
  },

  logout: () => endSession(null),

  updateProfile: async (name, email) => {
    if (PORTFOLIO) return 'forbidden';
    const started = apiSession();
    const cleanName = name.trim();
    const cleanEmail = email.trim();
    if (!cleanName || !cleanEmail) return 'error';

    if (API_BASE_URL) {
      try {
        const res = await apiFetch('/api/auth/profile', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: cleanName, email: cleanEmail }),
        });
        if (res.status === 409) return 'conflict';
        if (res.status === 403) return 'forbidden';
        if (res.status === 429) return 'rateLimited';
        if (res.ok === false) return 'error';
        // email 是權杖身分鍵：改完後端回發新權杖，沿用原儲存區。
        const data = (await res.json()) as { token: string; user: AuthUser };
        return renewSession(started, data.token, data.user) ? 'ok' : 'error';
      } catch {
        return 'error';
      }
    }

    // mock 模式：本地更新
    const user: AuthUser = { ...get().user, name: cleanName, email: cleanEmail };
    bindApiSession(saveBrowserSession(null, user, started?.storage ?? 'local'), true);
    set({ user });
    return 'ok';
  },

  applySession: (token, user, started) => !!API_BASE_URL && renewSession(started, token, user),
}));

function clearRefreshTimer() {
  if (refreshTimer !== null) clearTimeout(refreshTimer);
  refreshTimer = null;
}

/** 被其他分頁切換時只結束這個畫面，不清除新的共用登入。 */
function endSession(reason: AuthState['sessionNotice']) {
  attempt++;
  clearRefreshTimer();
  if (reason !== 'changed') clearBrowserSession(apiSession());
  bindApiSession(null);
  useAuthStore.setState({
    user: null, isAuthenticated: false, loginError: null, sessionNotice: reason, storageFallback: false,
  });
}

function syncSharedSession() {
  const active = apiSession();
  if (!active || active.storage !== 'local' || !API_BASE_URL) return;
  const shared = readBrowserSession(true, true);
  if (shared?.token === active.token) return;
  if (!shared?.token || !sameOwner(active.token, shared.token) || jwtExpMs(shared.token) <= Date.now()) {
    endSession('changed');
    return;
  }
  bindApiSession(shared, true);
  useAuthStore.setState({ user: shared.user });
  scheduleRefresh(shared.token);
}

/** 僅允許原工作階段、同一個登入者更新身分。 */
function renewSession(previous: BrowserSession | null, token: string, user: AuthUser): boolean {
  if (PORTFOLIO && !isDemoToken(token)) return false;
  if (!previous || apiSession() !== previous || !sameOwner(previous.token, token)) return false;
  // storage 事件可能尚在排隊，寫入前再次核對。
  syncSharedSession();
  if (apiSession() !== previous) return false;
  const session = saveBrowserSession(token, user, previous.storage);
  bindApiSession(session, true);
  useAuthStore.setState({ user, storageFallback: session.storage !== previous.storage || useAuthStore.getState().storageFallback });
  scheduleRefresh(token);
  return true;
}

function scheduleRefresh(token: string) {
  clearRefreshTimer();
  if (!API_BASE_URL) return;
  // 延遲有 12 小時上限：30 天的「記住我」權杖直接排「到期前 5 分鐘」會讓 setTimeout 溢位成立刻觸發
  // （見 lib/sessionRefresh 的 MAX_REFRESH_DELAY_MS）。
  refreshTimer = setTimeout(() => void doRefresh(), nextRefreshDelayMs(jwtExpMs(token), Date.now()));
}

async function doRefresh() {
  const started = apiSession();
  if (!started?.token) return;
  try {
    const res = await apiFetch('/api/auth/refresh', { method: 'POST' });
    if (apiSession() !== started) return;
    if (res.ok) {
      const data = (await res.json()) as { token: string; user: AuthUser };
      if (renewSession(started, data.token, data.user)) return;
    } else if (res.status !== 429 && res.status < 500) {
      endSession('expired');
      return;
    }
  } catch {
    // 網路或服務暫時失敗，保留尚未到期的登入。
  }
  if (apiSession() !== started) return;
  const remaining = jwtExpMs(started.token) - Date.now();
  if (remaining <= 0) endSession('expired');
  else refreshTimer = setTimeout(() => void doRefresh(), Math.min(30_000, remaining));
}

setUnauthorizedHandler(() => {
  const started = apiSession();
  syncSharedSession();
  if (started && started === apiSession()) endSession('expired');
});

if (API_BASE_URL && typeof window !== 'undefined') {
  const onStorage = (event: StorageEvent) => {
    if (event.storageArea !== browserStorage('local') || (event.key !== null && event.key !== AUTH_TOKEN_KEY)) return;
    syncSharedSession();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener('pageshow', syncSharedSession);
  import.meta.hot?.dispose(() => {
    clearRefreshTimer();
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('pageshow', syncSharedSession);
  });
  // 載入時已有工作階段：「記住我」的立刻換發一次（有使用就續期，每次打開 App 都把 30 天重新算起，
  // 換發成功後會自己排下一次）；其餘只排定到期前的自動換發。
  const saved = apiSession();
  if (saved?.token) {
    if (shouldRefreshOnLoad(saved.token)) void doRefresh();
    else scheduleRefresh(saved.token);
  }
}
