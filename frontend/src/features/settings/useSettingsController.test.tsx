// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import '@/i18n';
import { useSettingsController } from './useSettingsController';
import { useUiStore } from '@/store/uiStore';
import { useToastStore } from '@/store/toastStore';
import type { Platform } from '@/types/trade';

/**
 * mock 模式（未設定 `VITE_API_BASE_URL`，測試預設環境即是如此）：#16 的 409 前端配套
 * 只影響 API 模式的分支，mock 模式行為必須維持原樣——本地直接移除，不打 API、不顯示 toast。
 * API 模式的 409/成功/其他失敗分支見 useSettingsController.api.test.tsx。
 */
function seedPlatforms(): Platform[] {
  return [
    { id: 'pf-1', name: 'Apex', accounts: [{ id: 'ac-1', name: '50K' }] },
    { id: 'pf-2', name: 'Topstep', accounts: [{ id: 'ac-2', name: 'Combine' }] },
  ];
}

function renderController() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(() => useSettingsController(), { wrapper }).result;
}

describe('useSettingsController — mock 模式行為不變（#16）', () => {
  beforeEach(() => {
    useUiStore.setState({ platforms: seedPlatforms(), activeAccountIds: ['ac-1'] });
    useToastStore.setState({ messages: [] });
  });

  afterEach(() => {
    useUiStore.setState({ platforms: [], activeAccountIds: [] });
  });

  it('removeAccount：直接從本地 store 移除，不顯示 toast', async () => {
    const result = renderController();
    await act(async () => {
      await result.current.removeAccount('ac-1');
    });

    expect(useUiStore.getState().platforms[0].accounts.some((a) => a.id === 'ac-1')).toBe(false);
    expect(useToastStore.getState().messages).toHaveLength(0);
  });

  it('setAccountArchived：封存只標記封存時間，帳戶仍在清單且仍是已選帳戶（統計照舊計入）', async () => {
    const result = renderController();
    await act(async () => { await result.current.setAccountArchived('ac-1', true); });

    const account = useUiStore.getState().platforms[0].accounts[0];
    expect(account.archivedAt).toEqual(expect.any(String));
    expect(useUiStore.getState().activeAccountIds).toEqual(['ac-1']);
  });

  it('setAccountArchived：取消封存把封存時間清回 null', async () => {
    const result = renderController();
    await act(async () => { await result.current.setAccountArchived('ac-1', true); });
    await act(async () => { await result.current.setAccountArchived('ac-1', false); });

    expect(useUiStore.getState().platforms[0].accounts[0].archivedAt).toBeNull();
  });

  it('removePlatform：直接從本地 store 移除，不顯示 toast', async () => {
    const result = renderController();
    await act(async () => {
      await result.current.removePlatform('pf-1');
    });

    expect(useUiStore.getState().platforms.some((p) => p.id === 'pf-1')).toBe(false);
    expect(useToastStore.getState().messages).toHaveLength(0);
  });
});
