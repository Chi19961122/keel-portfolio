// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { AUTH_TOKEN_KEY, AUTH_USER_KEY, clearBrowserSession, readBrowserSession, saveBrowserSession } from './browserSession';

const user = { name: 'A', email: 'a@example.invalid' };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

it('被禁止存取兩種儲存區時完全在記憶體內運作', () => {
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new Error('blocked'); });
  vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => { throw new Error('blocked'); });
  expect(readBrowserSession(true)).toBeNull();
  const current = saveBrowserSession('A', user, 'local');
  expect(current.storage).toBe('memory');
  expect(() => clearBrowserSession(current)).not.toThrow();
});

it('分頁登入時優先取用自己的資料，不混搭其他分頁的權杖與名稱', () => {
  saveBrowserSession('B', { ...user, name: 'B' }, 'local');
  sessionStorage.setItem(AUTH_TOKEN_KEY, 'A');
  sessionStorage.setItem(AUTH_USER_KEY, '{');
  expect(readBrowserSession(true)).toEqual({ storage: 'session', token: 'A', user: null });
  sessionStorage.removeItem(AUTH_TOKEN_KEY);
  sessionStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
  expect(readBrowserSession(true)?.user?.name).toBe('B');
  expect(readBrowserSession(false)?.user?.name).toBe('A');
});

it('不能把憑證和其他使用者混在一起；寫入中途失敗時回退到分頁', () => {
  const original = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (this === localStorage && key === AUTH_TOKEN_KEY) throw new Error('quota');
    original.call(this, key, value);
  });
  expect(saveBrowserSession('A', user, 'local').storage).toBe('session');
  expect(localStorage.length).toBe(0);
  expect(readBrowserSession(true)).toEqual({ storage: 'session', token: 'A', user });
  const page = readBrowserSession(true)!;
  sessionStorage.setItem(AUTH_TOKEN_KEY, 'B');
  clearBrowserSession(page);
  expect(sessionStorage.getItem(AUTH_TOKEN_KEY)).toBe('B');
});

it('未記住登入時工作階段儲存區被拒絕也不會改用永久儲存', () => {
  vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => { throw new Error('blocked'); });
  const current = saveBrowserSession('A', user, 'session');
  expect(current.storage).toBe('memory');
  expect(localStorage.length).toBe(0);
});
