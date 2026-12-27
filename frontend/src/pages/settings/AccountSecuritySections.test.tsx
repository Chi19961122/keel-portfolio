// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/i18n';
import { useAuthStore } from '@/store/authStore';
import { getStoredToken } from '@/lib/apiClient';
import { ChangePasswordSection, ProfileSection } from './AccountSecuritySections';

vi.mock('@/lib/apiConfig', () => ({ PORTFOLIO: false, API_BASE_URL: 'http://api.test' }));

function account(version: number, demo = false) {
  const claims = { sub: '12', ver: version, exp: Math.floor(Date.now() / 1000) + 3600, demo: String(demo) };
  return { token: 'header.' + btoa(JSON.stringify(claims)) + '.test', user: { name: 'Trader', email: 'trade@local' } };
}

const fill = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });

async function mount(demo = false) {
  const request = vi.fn().mockResolvedValueOnce(Response.json(account(1, demo)));
  vi.stubGlobal('fetch', request);
  await useAuthStore.getState().login('trade@local', 'test-only', false);
  request.mockClear();
  const client = new QueryClient();
  render(<QueryClientProvider client={client}>
    <ProfileSection bare />
    <ChangePasswordSection withProfile />
  </QueryClientProvider>);
  return {
    request, client,
    name: screen.getByLabelText<HTMLInputElement>('Display name'),
    email: screen.getByLabelText<HTMLInputElement>('Email'),
    save: screen.getByRole<HTMLButtonElement>('button', { name: 'Save Profile' }),
    current: screen.getByLabelText<HTMLInputElement>('Current password'),
    next: screen.getByLabelText<HTMLInputElement>('New password'),
    change: screen.getByRole<HTMLButtonElement>('button', { name: 'Change Password' }),
  };
}

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  useAuthStore.getState().logout();
  vi.unstubAllGlobals();
});

describe('個人資料與密碼', () => {
  it('唯讀示範帳號直接說明限制，防止輸入或送出密碼', async () => {
    const { request, email, current, next, save, change } = await mount(true);
    expect(screen.getAllByText(/read-only demo/i)).toHaveLength(1);
    expect(current.placeholder).toBe('');
    expect(screen.queryByRole('button', { name: /Show current password/i })).toBeNull();
    expect(email.disabled || email.readOnly).toBe(true);
    for (const action of [save, change]) {
      expect(action.textContent).toBe('');
      expect(action.querySelector('svg')).toBeTruthy();
    }
    expect(current.disabled && next.disabled && save.disabled && change.disabled).toBe(true);
    expect(request).not.toHaveBeenCalled();
  });

  it('先驗證名稱、信箱與新密碼，無效時不呼叫 API', async () => {
    const { request, name, email, current, next, save, change } = await mount();
    fill(name, '名'.repeat(129));
    fill(email, 't est@local');
    fill(current, 'test-only');
    fill(next, 'short');
    for (const item of [name, email, next]) expect(item.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText(/at least 8/)).toBeTruthy();
    expect(save.disabled && change.disabled).toBe(true);
    fill(next, '        ');
    expect(change.disabled).toBe(true);
    expect(request).not.toHaveBeenCalled();
  });

  it('離線不排程，復線後保留輸入直到使用者重新送出', async () => {
    const { request, client, name, current, next, save, change } = await mount();
    fill(name, 'New name');
    fill(current, 'test-only');
    fill(next, '  sample  ');
    act(() => onlineManager.setOnline(false));
    expect(save.disabled && change.disabled).toBe(true);
    fireEvent.click(save);
    fireEvent.click(change);
    expect(screen.getAllByText(/offline/i).length).toBeGreaterThan(0);
    await act(async () => onlineManager.setOnline(true));
    expect(request).not.toHaveBeenCalled();
    expect(client.isMutating()).toBe(0);
    expect(current.value).toBe('test-only');
    expect(next.value).toBe('  sample  ');
    expect(name.value).toBe('New name');
    const renewed = account(2);
    request.mockResolvedValueOnce(Response.json(renewed));
    fireEvent.click(change);
    await screen.findByText('Password changed.');
    expect(JSON.parse(request.mock.calls[0][1].body).newPassword).toBe('  sample  ');
    expect(getStoredToken()).toBe(renewed.token);
    expect(current.value + next.value).toBe('');
    expect(name.value).toBe('New name');
    await waitFor(() => expect(client.getMutationCache().getAll()).toHaveLength(0));
  });

  it.each([
    [400, /current password is incorrect/i], [403, /read-only demo/i],
    [429, /too many attempts/i], [503, /confirm the password change/i], [0, /confirm the password change/i],
  ] as const)('錯誤 %s 保留欄位並說明原因', async (status, message) => {
    const { request, current, next, change } = await mount();
    if (status) request.mockResolvedValueOnce(Response.json({ title: '目前密碼錯誤' }, { status }));
    else request.mockRejectedValueOnce(new TypeError('network'));
    fill(current, 'test-only');
    fill(next, 'change-test-only');
    fireEvent.click(change);
    expect((await screen.findByRole('alert')).textContent).toMatch(message);
    expect(current.value).toBe('test-only');
    expect(next.value).toBe('change-test-only');
    expect(change.disabled).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([
    [403, /read-only demo/i], [429, /too many attempts/i], [503, /couldn't save/i],
  ] as const)('更新資料失敗 %s 不顯示成功且可以修正', async (status, message) => {
    const { request, name, save } = await mount();
    fill(name, 'Latest draft');
    request.mockResolvedValueOnce(new Response(null, { status }));
    fireEvent.click(save);
    expect((await screen.findByRole('alert')).textContent).toMatch(message);
    expect(name.value).toBe('Latest draft');
    expect(save.disabled).toBe(false);
    expect(screen.queryByText('Profile updated.')).toBeNull();
  });

  it('伺服器回傳其他 400 或不完整回應，不誤報目前密碼錯誤或宣稱成功', async () => {
    const { request, current, next, change } = await mount();
    fill(current, 'test-only');
    fill(next, 'change-test-only');
    for (const response of [Response.json({ errors: {} }, { status: 400 }), new Response(null, { status: 200 })]) {
      request.mockResolvedValueOnce(response);
      fireEvent.click(change);
      expect((await screen.findByRole('alert')).textContent).toMatch(/confirm the password change/i);
      expect(current.value).toBe('test-only');
      expect(next.value).toBe('change-test-only');
    }
  });

  it('另一個分頁換發個人資料時，保留本機草稿但不覆蓋新版本', async () => {
    const { request, name, email, save } = await mount();
    fill(name, 'Draft');
    act(() => useAuthStore.setState({ user: { name: 'Changed elsewhere', email: 'new@company' } }));
    expect(screen.getByRole('alert').textContent).toMatch(/profile changed/i);
    expect(save.disabled).toBe(true);
    expect(name.value).toBe('Draft');
    fireEvent.click(screen.getByRole('button', { name: 'Load latest details' }));
    expect(email.value).toBe('new@company');
    expect(name.value).toBe('Changed elsewhere');
    expect(request).not.toHaveBeenCalled();
  });

  it('個人資料衝突後保留草稿，送出時防止重複修改，成功以伺服器正規化後的資料為準', async () => {
    const { request, name, email, current, next, save, change } = await mount();
    fill(name, '  New name  ');
    fill(email, 'A@company');
    request.mockResolvedValueOnce(new Response(null, { status: 409 }));
    fireEvent.click(save);
    expect((await screen.findByRole('alert')).textContent).toMatch(/email is already/i);
    expect(email.value).toBe('A@company');
    fill(email, 'B@company');
    fill(current, 'test-only');
    fill(next, 'change-test-only');
    let finish!: (response: Response) => void;
    request.mockReturnValueOnce(new Promise<Response>((resolve) => { finish = resolve; }));
    fireEvent.click(save);
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    expect(name.disabled && email.disabled && change.disabled).toBe(true);
    finish(Response.json({ ...account(2), user: { name: 'New name', email: 'b@company' } }));
    await screen.findByText('Profile updated.');
    expect(name.value).toBe('New name');
    expect(email.value).toBe('b@company');
    expect(save.disabled).toBe(true);
  });
});
