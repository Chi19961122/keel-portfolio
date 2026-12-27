// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { useUserMutations } from './useUsers';

vi.mock('@/lib/apiConfig', () => ({ PORTFOLIO: false, API_BASE_URL: 'http://api.test' }));

const person = { id: 5, name: 'Reviewer', email: 'review@example.invalid', isAdmin: false };
function setup() {
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  const client = new QueryClient();
  const { result } = renderHook(useUserMutations, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  return { client, request, result };
}

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
});

describe('用戶管理的寫入時機', () => {
  it('五種帳戶操作離線時一律回報失敗，恢復連線後沒有延後寫入', async () => {
    const { result, request, client } = setup();
    act(() => onlineManager.setOnline(false));
    const actions = result.current;
    const errors = vi.fn();
    await act(async () => {
      actions.createUser.mutate(person, { onError: errors });
      actions.updateUser.mutate(person, { onError: errors });
      actions.resetPassword.mutate(person.id, { onError: errors });
      actions.generateResetLink.mutate(person.id, { onError: errors });
      actions.deleteUser.mutate(person.id, { onError: errors });
    });
    expect(client.isMutating()).toBe(0);
    expect(errors).toHaveBeenCalledTimes(5);
    await act(async () => onlineManager.setOnline(true));
    expect(request).not.toHaveBeenCalled();
  });

  it('更新及刪除成功要同步重設申請，避免舊的姓名或信箱留在畫面上', async () => {
    const { result, request, client } = setup();
    for (const action of ['update', 'delete']) {
      client.setQueryData(['users'], [person]);
      client.setQueryData(['reset-requests'], [{ userId: person.id }]);
      request.mockResolvedValueOnce(new Response(null, { status: 204 }));
      if (action === 'update') await result.current.updateUser.mutateAsync(person);
      else await result.current.deleteUser.mutateAsync(person.id);
      expect(client.getQueryState(['users'])?.isInvalidated).toBe(true);
      expect(client.getQueryState(['reset-requests'])?.isInvalidated).toBe(true);
    }
  });

  it('回傳空白密碼、無效連結或不符合協定的狀態不可顯示成功', async () => {
    const { result, request } = setup();
    request.mockResolvedValueOnce(Response.json({ temporaryPassword: '' }));
    await expect(result.current.resetPassword.mutateAsync(person.id)).rejects.toThrow();
    request.mockResolvedValueOnce(Response.json({ token: '', expiresAt: null }));
    await expect(result.current.generateResetLink.mutateAsync(person.id)).rejects.toThrow();
    request.mockResolvedValueOnce(Response.json({ user: person }, { status: 201 }));
    await expect(result.current.createUser.mutateAsync(person)).rejects.toThrow();
    request.mockResolvedValueOnce(new Response('unexpected page', { status: 200 }));
    await expect(result.current.deleteUser.mutateAsync(person.id)).rejects.toThrow();
  });

  it('管理操作不自動重試或洩漏原始錯誤內容，保留 HTTP 狀態供畫面判別', async () => {
    const { result, request } = setup();
    request.mockResolvedValueOnce(new Response('internal details', { status: 503 }));
    await expect(result.current.resetPassword.mutateAsync(person.id))
      .rejects.toMatchObject({ status: 503, message: expect.not.stringContaining('internal details') });
    expect(request).toHaveBeenCalledTimes(1);
  });
});
