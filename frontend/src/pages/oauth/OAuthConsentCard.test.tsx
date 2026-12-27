// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/i18n';
import { navigateTo, OAuthConsentCard } from './OAuthConsentCard';
import type { OAuthRequest } from '@/lib/oauthRequest';

vi.mock('@/lib/apiConfig', () => ({ PORTFOLIO: false, API_BASE_URL: 'http://localhost' }));

const request: OAuthRequest = {
  response_type: 'code',
  client_id: 'https://claude.ai/oauth/meta',
  redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
  code_challenge: 'c'.repeat(43),
  code_challenge_method: 'S256',
  scope: 'keel:read keel:write',
  state: 's1',
};

const validPreview = {
  isValid: true, error: null, errorDescription: null, errorRedirectUrl: null,
  clientName: 'Claude', clientHost: 'claude.ai', redirectHost: 'claude.ai',
  isLoopbackRedirect: false, scopes: ['keel:read', 'keel:write'],
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function renderCard(onExit = vi.fn()) {
  render(<QueryClientProvider client={new QueryClient()}>
    <OAuthConsentCard request={request} onExit={onExit} />
  </QueryClientProvider>);
  return onExit;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('顯示應用程式、權限與回到的主機；按允許才送出，成功後導回 Claude', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(json(validPreview))
    .mockResolvedValueOnce(json({ redirectUrl: 'https://claude.ai/api/mcp/auth_callback?code=x&state=s1' }));
  vi.stubGlobal('fetch', fetchMock);
  const assign = vi.spyOn(navigateTo, 'assign').mockImplementation(() => {});

  renderCard();

  // 首次掛載還會渲染整個登入頁。等候模擬的預覽請求完成，再核對權限與導向。
  await screen.findByRole('heading', { name: 'Allow Claude?' }, { timeout: 5000 });
  expect(screen.getByText('Read your accounts, trades and stats')).toBeTruthy();
  expect(screen.getByText(/Add trades for you/)).toBeTruthy();
  expect(screen.getByText(/go back to claude\.ai/)).toBeTruthy();
  expect(fetchMock.mock.calls[0][0]).toContain('/api/oauth/authorize?');
  expect(fetchMock.mock.calls[0][0]).toContain('client_id=https%3A%2F%2Fclaude.ai%2Foauth%2Fmeta');
  expect(assign).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Allow Claude' }));

  await waitFor(() => expect(assign).toHaveBeenCalledWith('https://claude.ai/api/mcp/auth_callback?code=x&state=s1'));
  const [url, init] = fetchMock.mock.calls[1];
  expect(url).toContain('/api/oauth/authorize/approve');
  expect(JSON.parse(init.body as string)).toEqual(request);
});

it('按拒絕送出 deny 並導回 Claude', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(json(validPreview))
    .mockResolvedValueOnce(json({ redirectUrl: 'https://claude.ai/api/mcp/auth_callback?error=access_denied' }));
  vi.stubGlobal('fetch', fetchMock);
  const assign = vi.spyOn(navigateTo, 'assign').mockImplementation(() => {});

  renderCard();
  fireEvent.click(await screen.findByRole('button', { name: 'Deny' }));

  await waitFor(() => expect(assign).toHaveBeenCalledWith(expect.stringContaining('error=access_denied')));
  expect(fetchMock.mock.calls[1][0]).toContain('/api/oauth/authorize/deny');
});

it('不信任的應用程式：只顯示錯誤，不導回任何網址，只能回到 Keel', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({
    ...validPreview, isValid: false, error: 'invalid_client', errorRedirectUrl: null, scopes: [],
  })));
  const assign = vi.spyOn(navigateTo, 'assign').mockImplementation(() => {});

  const onExit = renderCard();

  expect((await screen.findByRole('alert')).textContent).toContain('only accepts connection requests from Claude');
  expect(screen.queryByRole('button', { name: 'Allow Claude' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Back to Keel' }));
  expect(onExit).toHaveBeenCalled();
  expect(assign).not.toHaveBeenCalled();
});

it('本機回呼（Claude Code）時顯示額外提醒；示範帳號按允許時說明不能連線', async () => {
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(json({ ...validPreview, redirectHost: 'localhost', isLoopbackRedirect: true }))
    .mockResolvedValueOnce(new Response(null, { status: 403 })));
  const assign = vi.spyOn(navigateTo, 'assign').mockImplementation(() => {});

  renderCard();

  expect(await screen.findByText(/program on this computer \(localhost\)/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Allow Claude' }));
  expect((await screen.findByRole('alert')).textContent).toContain('demo account');
  expect(assign).not.toHaveBeenCalled();
});
