// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch, apiSession, AUTH_TOKEN_KEY, AUTH_USER_KEY } from '@/lib/apiClient';
import { useAuthStore } from './authStore';

vi.mock('@/lib/apiConfig', () => ({ PORTFOLIO: false, API_BASE_URL: 'http://api.test' }));

function identity(sub: string, version = 1, ttl = 3600) {
  return {
    token: 'header.' + btoa(JSON.stringify({ sub, ver: version, exp: Math.floor(Date.now() / 1000) + ttl })) + '.test',
    user: { name: sub, email: sub + '@example.invalid' },
  };
}

const fetcher = vi.fn();
const store = () => useAuthStore.getState();

async function signIn(sub: string, remember = true, ttl = 3600) {
  const data = identity(sub, 1, ttl);
  fetcher.mockResolvedValueOnce(Response.json(data));
  expect(await store().login(data.user.email, 'test-password', remember)).toBe(true);
  return data;
}

function pending() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => { resolve = done; });
  fetcher.mockReturnValueOnce(promise);
  return resolve;
}

function replaceShared(data: ReturnType<typeof identity> | null, dispatch = true) {
  if (data) {
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(data.user));
    localStorage.setItem(AUTH_TOKEN_KEY, data.token);
  } else {
    localStorage.clear();
  }
  if (dispatch) window.dispatchEvent(new StorageEvent('storage', {
    storageArea: localStorage, key: data ? AUTH_TOKEN_KEY : null, newValue: data?.token ?? null,
  }));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', fetcher);
});

afterEach(() => {
  vi.restoreAllMocks();
  store().logout();
  fetcher.mockReset();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  vi.useRealTimers();
});

describe('工作階段與延遲回應', () => {
  it('已登出後收到換發回應也不會重新登入', async () => {
    await signIn('A', true, 300);
    const resolve = pending();
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetcher).toHaveBeenLastCalledWith('http://api.test/api/auth/refresh', expect.anything());
    store().logout();
    resolve(Response.json(identity('A', 2)));
    await vi.advanceTimersByTimeAsync(10);
    expect(store().isAuthenticated).toBe(false);
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('切換身分後上一個請求的 401 不影響新登入，舊的成功資料也不交還畫面', async () => {
    await signIn('A');
    const old401 = pending();
    const first = apiFetch('/api/settings').catch((e: Error) => e.name);
    const old200 = pending();
    const second = apiFetch('/api/export').catch((e: Error) => e.name);
    store().logout();
    const b = await signIn('B');
    old401(new Response(null, { status: 401 }));
    old200(Response.json({ old: true }));
    await first;
    expect(store().user).toEqual(b.user);
    expect(await second).toBe('AbortError');
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBe(b.token);
  });

  it('同一人換發後忽略舊權杖的 401，目前的 401 仍照常登出', async () => {
    await signIn('A');
    const resolve = pending();
    const previous = apiFetch('/api/settings').catch(() => undefined);
    const renewed = identity('A', 2);
    store().applySession(renewed.token, renewed.user, apiSession());
    resolve(new Response(null, { status: 401 }));
    await previous;
    expect(store().user).toEqual(renewed.user);
    fetcher.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await apiFetch('/api/settings');
    expect(store().isAuthenticated).toBe(false);
  });

  it('更新個人資料晚到不會覆蓋新身分，也不會接受另一人的密碼更新回應', async () => {
    await signIn('A');
    const done = pending();
    const profile = store().updateProfile('A2', 'new@example.invalid');
    store().logout();
    const b = await signIn('B');
    const old = identity('A', 2);
    done(Response.json(old));
    expect(await profile).toBe('error');
    store().applySession(old.token, old.user, apiSession());
    expect(store().user).toEqual(b.user);
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBe(b.token);
  });

  it('同帳號登出後重新登入，較早的改密碼回應不能覆蓋目前登入', async () => {
    await signIn('A');
    const previous = apiSession();
    store().logout();
    const current = await signIn('A');
    const old = identity('A', 2);
    store().applySession(old.token, old.user, previous);
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBe(current.token);
  });

  it('換發遇到 503 保留登入狀態並重試，登出後停止', async () => {
    const a = await signIn('A', true, 300);
    fetcher.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(store().user).toEqual(a.user);
    const next = identity('A', 2);
    fetcher.mockResolvedValueOnce(Response.json(next));
    await vi.advanceTimersByTimeAsync(30000);
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBe(next.token);
    store().logout();
    await vi.advanceTimersByTimeAsync(3600_000);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('無法持久儲存仍可在目前畫面登入和登出，重整不保留權杖', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    const a = await signIn('A');
    fetcher.mockResolvedValueOnce(Response.json({}));
    await apiFetch('/api/settings');
    expect(fetcher.mock.lastCall?.[1].headers.get('Authorization')).toBe('Bearer ' + a.token);
    expect(sessionStorage.length + localStorage.length).toBe(0);
    store().logout();
    expect(store().isAuthenticated).toBe(false);
  });
});

describe('分頁間登入狀態', () => {
  it('其他分頁改用另一身分時回登入頁，舊分頁不會清掉新身分', async () => {
    await signIn('A');
    const b = identity('B');
    replaceShared(b);
    expect(store().isAuthenticated).toBe(false);
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBe(b.token);
  });

  it('尚未收到 storage 通知的舊畫面，不能拿另一人的權杖送出請求或清掉新身分', async () => {
    const a = await signIn('A');
    const b = identity('B');
    replaceShared(b, false);
    fetcher.mockResolvedValueOnce(Response.json({}));
    await apiFetch('/api/settings').catch(() => undefined);
    if (fetcher.mock.calls.length > 1) expect(fetcher.mock.lastCall?.[1].headers.get('Authorization')).toBe('Bearer ' + a.token);
    store().logout();
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBe(b.token);
  });

  it('同一人換發可同步，另一分頁登出時也清除目前畫面', async () => {
    await signIn('A');
    const renewed = identity('A', 2);
    renewed.user.name = 'New name';
    replaceShared(renewed);
    expect(store().user).toEqual(renewed.user);
    replaceShared(null);
    expect(store().isAuthenticated).toBe(false);
  });

  it('未記住登入的分頁獨立，不吃其他分頁的共用登入，也不將其登出', async () => {
    const a = await signIn('A', false);
    const b = identity('B');
    replaceShared(b);
    expect(store().user).toEqual(a.user);
    fetcher.mockResolvedValueOnce(Response.json({}));
    await apiFetch('/api/settings');
    expect(fetcher.mock.lastCall?.[1].headers.get('Authorization')).toBe('Bearer ' + a.token);
    store().logout();
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBe(b.token);
  });
});
