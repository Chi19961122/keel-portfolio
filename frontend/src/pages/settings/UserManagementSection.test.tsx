// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { Settings } from './Settings';
import { useAuthStore } from '@/store/authStore';
import { UserManagementSection } from './UserManagementSection';

vi.mock('@/lib/apiConfig', () => ({ PORTFOLIO: false, API_BASE_URL: 'http://api.test' }));

const buyer = { id: 31, name: 'Buyer', email: 'buyer@local', isAdmin: false };
const owner = { id: 42, name: 'Owner', email: 'owner@local', isAdmin: true };
const pending = { userId: 31, email: buyer.email, displayName: buyer.name, requestedAt: '2026-07-10T06:00:00Z' };
const button = (name: string, container = document.body) => within(container).getByRole('button', { name });
const fill = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const users = vi.fn(async () => Response.json([buyer, owner]));
  const requests = vi.fn(async () => Response.json([pending]));
  const write = vi.fn();
  vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
    if (init.method) return write(url, init);
    return url.endsWith('reset-requests') ? requests() : users();
  }));
  render(<QueryClientProvider client={client}><UserManagementSection /></QueryClientProvider>);
  return { client, users, requests, write };
}

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  useAuthStore.setState({ user: null });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('管理員設定', () => {
  it.each([false, true])('管理員入口隨權限變動，僅展開時取資料，手機版 %s', async (mobile) => {
    vi.stubGlobal('matchMedia', () => ({
      matches: mobile, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }));
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const request = vi.fn(async () => Response.json([]));
    vi.stubGlobal('fetch', request);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    useAuthStore.setState({ user: buyer });
    render(<QueryClientProvider client={client}><Settings /></QueryClientProvider>);
    expect(screen.queryByRole('button', { name: 'Users' })).toBeNull();
    act(() => useAuthStore.setState({ user: owner }));
    expect(request).not.toHaveBeenCalled();
    fireEvent.click(button('Users'));
    expect(screen.getByRole('searchbox')).toBeTruthy();
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    act(() => useAuthStore.setState({ user: buyer }));
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Users' })).toBeNull();
    if (!mobile) expect(screen.getByLabelText('Display name')).toBeTruthy();
    act(() => useAuthStore.setState({ user: owner }));
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('帳號操作使用有名稱的圖示，管理員無直接重設，Esc 先清掉搜尋', async () => {
    const { write } = mount();
    const group = await screen.findByRole('group', { name: buyer.email });
    for (const name of ['Edit', 'Generate reset link', 'Reset password', 'Delete']) {
      const control = button(name, group);
      expect(control.textContent).toBe('');
      expect(control.querySelector('svg')).toBeTruthy();
    }
    const own = screen.getByRole('group', { name: owner.email });
    expect(within(own).queryByRole('button', { name: 'Reset password' })).toBeNull();
    const search = screen.getByRole('searchbox');
    fill(search, 'buyer');
    expect(screen.queryByText('owner@local')).toBeNull();
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(screen.getByText('owner@local')).toBeTruthy();
    expect(write).not.toHaveBeenCalled();
  });

  it('新增與編輯均保護未儲存內容並正確驗證，欄位提示與回應分開', async () => {
    const { write } = mount();
    const trigger = await screen.findByRole('button', { name: 'Add User' });
    await waitFor(() => expect(trigger.hasAttribute('disabled')).toBe(false));
    fireEvent.click(trigger);
    const form = screen.getByRole('dialog');
    const add = button('Add User', form);
    fill(screen.getByLabelText('Name'), ' New Buyer ');
    fill(screen.getByLabelText('Email'), 'bad');
    expect(add.hasAttribute('disabled')).toBe(true);
    fill(screen.getByLabelText('Email'), 'review@local');
    fireEvent.click(button('Cancel', form));
    fireEvent.click(button('Keep editing'));
    expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe(' New Buyer ');
    write.mockResolvedValueOnce(Response.json({ user: { email: 'review@local' }, temporaryPassword: 'test value' }, { status: 201 }));
    fireEvent.click(add);
    await screen.findByRole('dialog', { name: 'Temporary password' });
    expect(JSON.parse(write.mock.calls[0][1].body)).toEqual({ email: 'review@local', name: 'New Buyer' });
    fireEvent.click(button('Close', screen.getByRole('dialog')));
    fireEvent.click(button('Edit', screen.getByRole('group', { name: buyer.email })));
    fill(screen.getByLabelText('Name'), 'New name');
    fill(screen.getByLabelText('Email'), 'update@local');
    expect(screen.getByText(/signed out on all/i)).toBeTruthy();
    write.mockResolvedValueOnce(new Response(null, { status: 204 }));
    fireEvent.click(button('Save'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(JSON.parse(write.mock.calls[1][1].body)).toEqual({ name: 'New name', email: 'update@local', isAdmin: false });
  });

  it('使用者與待重設清單分開重試，重新載入成功後依信箱搜尋和篩選申請', async () => {
    const { client, users, requests } = mount();
    await screen.findByText('Reset requested');
    requests.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await act(async () => { await client.invalidateQueries({ queryKey: ['reset-requests'] }); });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/could not load pending reset requests/i);
    expect(screen.getByText('owner@local')).toBeTruthy();
    expect(screen.queryByText('Reset requested')).toBeNull();
    fireEvent.click(button('Retry', alert));
    await screen.findByText('Reset requested');
    expect(users).toHaveBeenCalledTimes(1);
    expect(requests).toHaveBeenCalledTimes(3);
    const filter = screen.getByRole('searchbox', { name: 'Find a user' });
    fill(filter, 'OWNER@');
    expect(screen.queryByText('buyer@local')).toBeNull();
    fill(filter, '');
    fireEvent.click(screen.getByRole('checkbox', { name: /Pending reset requests/i }));
    expect(screen.queryByText('owner@local')).toBeNull();
    expect(screen.getByText('buyer@local')).toBeTruthy();
  });

  it('重設先核對對象。取消、斷線及重連不會送出，503 可在原處確認再試', async () => {
    const { write, client } = mount();
    const trigger = await screen.findByRole('button', { name: 'Reset password' });
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain(buyer.email);
    expect(dialog.textContent).toMatch(/sign.*out/i);
    expect(document.activeElement).toBe(button('Cancel', dialog));
    fireEvent.click(button('Cancel', dialog));
    fireEvent.click(trigger);
    const confirm = button('Reset password', screen.getByRole('dialog'));
    act(() => onlineManager.setOnline(false));
    expect(confirm.hasAttribute('disabled')).toBe(true);
    fireEvent.click(confirm);
    await act(async () => onlineManager.setOnline(true));
    expect(write).not.toHaveBeenCalled();
    write.mockResolvedValueOnce(new Response('private details', { status: 503 }));
    fireEvent.click(confirm);
    const warning = await within(screen.getByRole('dialog')).findByRole('alert');
    expect(warning.textContent).toMatch(/could not confirm/i);
    expect(warning.textContent).not.toContain('private details');
    write.mockResolvedValueOnce(Response.json({ temporaryPassword: 'sample-for-test' }));
    fireEvent.click(confirm);
    const field = await screen.findByLabelText<HTMLInputElement>('Temporary password', { selector: 'input' });
    expect(field.value).toBe('sample-for-test');
    expect(field.type).toBe('password');
    expect(screen.getByRole('dialog').textContent).toContain('buyer@local');
    expect(write).toHaveBeenCalledTimes(2);
    fireEvent.click(button('Close', screen.getByRole('dialog')));
    expect(screen.queryByDisplayValue('sample-for-test')).toBeNull();
    await waitFor(() => expect(client.getMutationCache().getAll()).toHaveLength(0));
  });

  it('連結使用後端到期日，複製權限被拒絕就選取文字讓使用者手動複製', async () => {
    const { write } = mount();
    const clipboard = { writeText: vi.fn().mockRejectedValue(new Error('denied')) };
    vi.stubGlobal('navigator', { ...navigator, clipboard });
    await screen.findByText('Reset requested');
    fireEvent.click(screen.getAllByRole('button', { name: 'Generate reset link' })[0]);
    expect(write).not.toHaveBeenCalled();
    write.mockResolvedValueOnce(Response.json({ token: 'sample+value', expiresAt: '2099-01-02T00:00:00Z' }));
    fireEvent.click(button('Generate reset link', screen.getByRole('dialog')));
    const field = await screen.findByLabelText<HTMLInputElement>('Reset link', { selector: 'input' });
    expect(field.value).toBe(location.origin + '/?resetToken=sample%2Bvalue');
    expect(screen.getByRole('dialog').textContent).toContain('2099');
    fireEvent.click(button('Copy link'));
    await screen.findByText(/copy it manually/i);
    expect(document.activeElement).toBe(field);
    expect(field.selectionEnd).toBe(field.value.length);
    expect(clipboard.writeText).toHaveBeenCalledOnce();
  });

  it('目標變動時阻止舊確認。刪除最後一位管理員的衝突保留在對話框', async () => {
    const { client, write } = mount();
    await screen.findByText('owner@local');
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]);
    const dialog = screen.getByRole('dialog');
    act(() => client.setQueryData(['users'], [{ ...buyer, email: 'someone@local' }, owner]));
    expect((await within(dialog).findByRole('alert')).textContent).toMatch(/details changed/i);
    expect(button('Delete', dialog).hasAttribute('disabled')).toBe(true);
    fireEvent.click(button('Cancel', dialog));
    expect(write).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[1]);
    write.mockResolvedValueOnce(Response.json({ title: '系統至少需保留一位管理員' }, { status: 409 }));
    fireEvent.click(button('Delete', screen.getByRole('dialog')));
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toMatch(/at least one admin/i);
  });
});
