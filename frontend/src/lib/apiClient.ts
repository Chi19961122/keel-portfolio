import { API_BASE_URL, PORTFOLIO } from './apiConfig';
import { ApiStatusError } from './apiError';
import { isDemoToken } from './jwtClaims';
import type { BrowserSession } from './browserSession';

export { AUTH_TOKEN_KEY, AUTH_USER_KEY } from './browserSession';

let current: BrowserSession | null = null;
let generation = 0;

/** 登入、登出開啟新的工作階段。同一人的換發只更新權杖，不中斷一般資料請求。 */
export function bindApiSession(session: BrowserSession | null, renewed = false) {
  current = session;
  if (!renewed) generation++;
}

export function apiSession() {
  return current;
}

export function getStoredToken(): string | null {
  return current?.token ?? null;
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: () => void) {
  unauthorizedHandler = handler;
}

const ANONYMOUS = new Set(PORTFOLIO
  ? ['/api/auth/login']
  : ['/api/auth/login', '/api/auth/register', '/api/auth/forgot-password', '/api/auth/reset-password']);

/** 身分綁定目前畫面，不能在每個請求出發時改用別的分頁寫入的權杖。 */
export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const started = generation;
  const token = ANONYMOUS.has(path) ? null : getStoredToken();
  // 試填或匯入預覽內容留在瀏覽器。仍由後端 DemoAccountWriteFilter 獨立把關。
  const method = init?.method?.toUpperCase() ?? 'GET';
  const refresh = method === 'POST' && path === '/api/auth/refresh';
  const login = method === 'POST' && path === '/api/auth/login';
  if (method !== 'GET' && !refresh && !login && (PORTFOLIO || isDemoToken(token))) {
    throw new ApiStatusError(403, '示範帳號唯讀');
  }
  const headers = new Headers(init?.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
  if (started !== generation) throw new DOMException('工作階段已變更', 'AbortError');
  if (res.status === 401 && token && token === getStoredToken()) unauthorizedHandler?.();
  return res;
}
