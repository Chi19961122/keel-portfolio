export const AUTH_TOKEN_KEY = 'chi_auth_token';
export const AUTH_USER_KEY = 'chi_auth_user';

export interface AuthUser {
  name: string;
  email: string;
  isAdmin?: boolean;
}

export interface BrowserSession {
  token: string | null;
  user: AuthUser | null;
  storage: 'local' | 'session' | 'memory';
}

/** 隱私模式可能連取得 storage 物件就拋錯。 */
export function browserStorage(kind: BrowserSession['storage']): Storage | null {
  try {
    if (kind === 'local') return localStorage;
    if (kind === 'session') return sessionStorage;
  } catch {
    return null;
  }
  return null;
}

function parseUser(raw: string | null): AuthUser | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Partial<AuthUser> | null;
    if (typeof data?.name !== 'string' || typeof data.email !== 'string') return null;
    return { name: data.name, email: data.email, ...(typeof data.isAdmin === 'boolean' ? { isAdmin: data.isAdmin } : {}) };
  } catch {
    return null;
  }
}

/** 未勾記住我時，先找本分頁的工作階段。名稱和權杖永遠由同一個儲存區讀取。 */
export function readBrowserSession(requireToken: boolean, sharedOnly = false): BrowserSession | null {
  const sources = sharedOnly ? ['local'] as const : ['session', 'local'] as const;
  for (const storage of sources) {
    try {
      const target = browserStorage(storage);
      if (!target) continue;
      const token = target.getItem(AUTH_TOKEN_KEY);
      const user = parseUser(target.getItem(AUTH_USER_KEY));
      if (requireToken ? token : user) return { token, user, storage };
    } catch {
      // 一個儲存區被拒絕時，仍可讀取另一個。
    }
  }
  return null;
}

/** 登出只移除目前分頁所持有的權杖，避免把另一個分頁剛完成的登入一起清除。 */
export function clearBrowserSession(session: BrowserSession | null) {
  if (!session) return;
  try {
    const target = browserStorage(session.storage);
    if (!target || target.getItem(AUTH_TOKEN_KEY) !== session.token) return;
    target.removeItem(AUTH_TOKEN_KEY);
    target.removeItem(AUTH_USER_KEY);
  } catch {
    // 仍會清除記憶體內的登入狀態。
  }
}

/** 先存顯示資訊，最後更新權杖供其他分頁同步。失敗僅可降級至較短的保存期限。 */
export function saveBrowserSession(
  token: string | null, user: AuthUser, preferred: BrowserSession['storage'],
): BrowserSession {
  const target = browserStorage(preferred);
  if (target) {
    let wroteUser = false;
    try {
      target.setItem(AUTH_USER_KEY, JSON.stringify(user));
      wroteUser = true;
      if (token) target.setItem(AUTH_TOKEN_KEY, token);
      else target.removeItem(AUTH_TOKEN_KEY);
      return { token, user, storage: preferred };
    } catch {
      if (wroteUser) {
        try {
          target.removeItem(AUTH_USER_KEY);
          target.removeItem(AUTH_TOKEN_KEY);
        } catch {
          // 拒絕清理時，這個分頁仍只使用已登入的身分。
        }
      }
    }
  }
  if (preferred === 'local') return saveBrowserSession(token, user, 'session');
  return { token, user, storage: 'memory' };
}
