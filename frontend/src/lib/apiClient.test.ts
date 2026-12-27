import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiFetch, bindApiSession, setUnauthorizedHandler } from './apiClient';

vi.mock('./apiConfig', () => ({ PORTFOLIO: false, API_BASE_URL: 'https://unit.test' }));

afterEach(() => {
  bindApiSession(null);
  setUnauthorizedHandler(() => undefined);
  vi.unstubAllGlobals();
});

describe('API 呼叫只使用當前分頁的登入狀態', () => {
  it('不把私人端點的權杖帶到登入、註冊或忘記密碼，也不因這些回應登出', async () => {
    const logout = vi.fn();
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 401 }));
    vi.stubGlobal('fetch', fetcher);
    setUnauthorizedHandler(logout);
    bindApiSession({ token: 'first', user: null, storage: 'memory' });
    for (const action of ['login', 'register', 'forgot-password', 'reset-password']) {
      await apiFetch('/api/auth/' + action, { method: 'POST' });
      expect(new Headers(fetcher.mock.lastCall?.[1]?.headers).has('Authorization')).toBe(false);
    }
    expect(logout).not.toHaveBeenCalled();
    await apiFetch('/api/auth/refresh', { method: 'POST' });
    expect(new Headers(fetcher.mock.lastCall?.[1]?.headers).get('Authorization')).toBe('Bearer first');
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('示範填寫內容在本機停止，仍能查詢、匯出、換發及換人登入', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetcher);
    const token = 'header.' + btoa(JSON.stringify({ demo: 'true' })) + '.test';
    bindApiSession({ token, user: null, storage: 'memory' });
    for (const [method, path] of [
      ['post', '/api/trades'], ['POST', '/api/trades/import'], ['PUT', '/api/transactions/8'],
      ['DELETE', '/api/settings/tags/foo'], ['PUT', '/api/auth/refresh'], ['PATCH', '/api/auth/profile'],
    ]) {
      await expect(apiFetch(path, { method })).rejects.toMatchObject({ name: 'ApiStatusError', status: 403 });
    }
    expect(fetcher).not.toHaveBeenCalled();
    await apiFetch('/api/export');
    await apiFetch('/api/trades', { method: 'get' });
    await apiFetch('/api/auth/refresh', { method: 'post' });
    expect(new Headers(fetcher.mock.lastCall?.[1]?.headers).get('Authorization')).toBe('Bearer ' + token);
    await apiFetch('/api/auth/login', { method: 'POST' });
    expect(new Headers(fetcher.mock.lastCall?.[1]?.headers).has('Authorization')).toBe(false);
    bindApiSession({ token: 'ordinary', user: null, storage: 'session' });
    await apiFetch('/api/trades', { method: 'POST' });
    expect(new Headers(fetcher.mock.lastCall?.[1]?.headers).get('Authorization')).toBe('Bearer ordinary');
    expect(fetcher).toHaveBeenCalledTimes(5);
  });

  it('換發後仍可接收同一人的既有資料；即使重新登入取得相同字串，也不沿用上一次的回應', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: true })));
    bindApiSession({ token: 'first', user: null, storage: 'session' });
    const own = apiFetch('/api/settings');
    const renewed = { token: 'next', user: null, storage: 'session' as const };
    bindApiSession(renewed, true);
    expect((await own).ok).toBe(true);
    const stale = apiFetch('/api/export');
    bindApiSession(null);
    bindApiSession(renewed);
    await expect(stale).rejects.toMatchObject({ name: 'AbortError' });
  });
});
