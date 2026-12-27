// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/i18n';
import { useAuthStore } from '@/store/authStore';
import { LoginCard } from './LoginCard';

vi.mock('@/lib/apiConfig', () => ({ PORTFOLIO: false, API_BASE_URL: 'http://localhost' }));

function mount() {
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  render(<QueryClientProvider client={new QueryClient()}><LoginCard /></QueryClientProvider>);
  return {
    request,
    email: screen.getByLabelText('Email'),
    password: screen.getByLabelText('Password'),
    login: screen.getByRole('button', { name: 'Log In' }),
  };
}
const fill = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useAuthStore.setState({ loginError: null });
});

describe('登入與申請重設密碼', () => {
  it('未填或信箱格式錯誤就地提示並聚焦，不冒充帳密錯誤，也不發出登入請求', () => {
    const { email, password, login, request } = mount();
    fireEvent.click(login);
    expect(document.activeElement).toBe(email);
    expect(email.getAttribute('aria-invalid')).toBe('true');
    expect(password.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Enter your email.').id).toBe(email.getAttribute('aria-describedby'));
    expect(screen.getByText('Enter your password.').id).toBe(password.getAttribute('aria-describedby'));
    expect(screen.queryByText('Incorrect email or password.')).toBeNull();
    fill(email, 'not-an-email');
    fireEvent.click(login);
    expect(screen.getByText('Enter a valid email address.')).toBeTruthy();
    fill(email, 'buyer@example.invalid');
    fill(password, '   ');
    fireEvent.click(login);
    expect(document.activeElement).toBe(password);
    expect(request).not.toHaveBeenCalled();
    const remember = screen.getByRole('checkbox', { name: 'Remember me', checked: true });
    fireEvent.click(remember);
    expect(screen.getByRole('checkbox', { name: 'Remember me', checked: false })).toBe(remember);
  });

  it.each([
    [401, 'Incorrect email or password.'],
    [429, 'Too many attempts. Please try again later.'],
    [503, 'Login is temporarily unavailable. Please try again later.'],
    [0, 'Could not connect. Check your connection and try again.'],
  ] as const)('區分登入失敗 %s，編輯後清除舊錯誤', async (status, expected) => {
    const { email, password, login, request } = mount();
    if (status === 0) request.mockRejectedValueOnce(new TypeError('offline'));
    else request.mockResolvedValueOnce(new Response('private details', { status }));
    fill(email, 'buyer@example.invalid');
    fill(password, '  example  ');
    fireEvent.click(login);
    expect((await screen.findByRole('alert')).textContent).toBe(expected);
    expect(JSON.parse(request.mock.calls[0][1].body).password).toBe('  example  ');
    fill(password, 'other sample');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('忘記密碼欄位驗證、失敗與受理，只有 202 提示已受理', async () => {
    const { request } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    const button = screen.getByRole('button', { name: 'Notify admin' });
    const email = screen.getByLabelText('Email');
    fill(email, 'not-an-email');
    fireEvent.click(button);
    expect(request).not.toHaveBeenCalled();
    fill(email, 'buyer@example.invalid');
    for (const status of [503, 429]) {
      request.mockResolvedValueOnce(new Response(null, { status }));
      fireEvent.click(button);
      await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(status === 429 ? /Too many attempts/ : /try again/));
      expect(screen.queryByText(/request received/i)).toBeNull();
    }
    request.mockResolvedValueOnce(new Response(null, { status: 202 }));
    fireEvent.click(button);
    expect((await screen.findByRole('status')).textContent).toMatch(/request received/i);
  });
});
