// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTH_TOKEN_KEY, bindApiSession } from '@/lib/apiClient';
import { readBrowserSession } from '@/lib/browserSession';
import { accountPreferences } from './accountPreferences';

vi.mock('@/lib/apiConfig', () => ({ PORTFOLIO: false, API_BASE_URL: 'http://api.test' }));

function signIn(sub: string, storage = localStorage) {
  localStorage.removeItem(AUTH_TOKEN_KEY);
  sessionStorage.removeItem(AUTH_TOKEN_KEY);
  storage.setItem(AUTH_TOKEN_KEY, 'header.' + btoa(JSON.stringify({ sub })) + '.test');
  bindApiSession(readBrowserSession(true));
  return accountPreferences()!;
}

afterEach(() => {
  bindApiSession(null);
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe('登入身分的本機偏好', () => {
  it('身分相異、帳戶名稱相同也不會互相覆寫；無權杖或無 sub 不共用預設鍵', () => {
    localStorage.setItem('chi_weekly_read', '2026-12-07');
    expect(accountPreferences()).toBeNull();
    expect(signIn('')).toBeNull();
    const a = signIn('a');
    a.save(['same']);
    a.saveDashboard({
      showCents: true,
      kpiVisible: { ...a.dashboard.kpiVisible, maxdd: false },
      weeklyRead: { from: '2026-12-07', accountIds: ['same'] },
    });
    const b = signIn('b');
    expect(b.ids).toEqual([]);
    expect(b.dashboard.kpiVisible.maxdd).toBe(true);
    expect(b.dashboard.showCents).toBe(false);
    expect(b.dashboard.weeklyRead).toBeNull();
    b.clear();
    const again = signIn('a');
    expect(again.ids).toEqual(['same']);
    expect(again.dashboard.kpiVisible.maxdd).toBe(false);
    expect(again.dashboard.showCents).toBe(true);
    expect(again.dashboard.weeklyRead?.accountIds).toEqual(['same']);
  });

  it('未勾記住我時只寫分頁工作階段，配額不足和讀取被拒絕也不會中斷', () => {
    const a = signIn('tab', sessionStorage);
    a.save(['buyer']);
    a.saveDashboard(a.dashboard);
    expect(localStorage.length).toBe(0);
    expect(signIn('tab', sessionStorage).ids).toEqual(['buyer']);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(() => a.saveDashboard(a.dashboard)).not.toThrow();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(accountPreferences()).toBeNull();
  });
});
