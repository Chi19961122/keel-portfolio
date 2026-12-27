// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/i18n';
import { ResetPasswordCard } from './ResetPasswordCard';

vi.mock('@/lib/apiConfig', () => ({ PORTFOLIO: false, API_BASE_URL: 'http://localhost' }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

it('重設頁區分連線和失效錯誤，成功才清除網址內的範例參數', async () => {
  window.history.replaceState(null, '', '/?resetToken=fixture');
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  render(<QueryClientProvider client={new QueryClient()}>
    <ResetPasswordCard token="fixture" onExit={vi.fn()} />
  </QueryClientProvider>);
  for (const label of ['New password', 'Confirm password']) {
    fireEvent.change(screen.getByLabelText(label), { target: { value: 'temporary-example' } });
  }
  const submit = screen.getByRole('button', { name: 'Update password' });
  for (const [status, error] of [
    [503, 'temporarily unavailable'], [429, 'Too many attempts'], [400, 'invalid or has expired'],
    [0, 'Could not connect'],
  ] as const) {
    if (status) request.mockResolvedValueOnce(new Response(null, { status }));
    else request.mockRejectedValueOnce(new TypeError('offline'));
    fireEvent.click(submit);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(error));
    expect(window.location.search).toBe('?resetToken=fixture');
  }
  request.mockResolvedValueOnce(new Response(null, { status: 204 }));
  fireEvent.click(submit);
  await screen.findByRole('status');
  expect(window.location.search).toBe('');
  expect(screen.queryByLabelText('New password')).toBeNull();
});
