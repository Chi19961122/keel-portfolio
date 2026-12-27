// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import '@/i18n'; // toast 文案走 i18n，需要實例先初始化
import type { Platform } from '@/types/trade';

/**
 * #16 前端配套：removeAccount/removePlatform 原本是「先樂觀移除本地 state、API 失敗
 * 只 console.error」——後端新增「底下仍有交易/資金紀錄 → 409」之後，這條路徑幾乎每次
 * 都會撞上真實帳戶，畫面因此變成「刪掉了 → 重新整理又回來」的說謊畫面。
 *
 * 改成悲觀式（等 API 成功才動本地 store），這裡驗證：409 時本地 state 完全不變＋顯示
 * 後端 detail 的 toast；成功時才真的移除；其他失敗顯示通用文案（不是後端 detail）。
 *
 * 沿用 useTradeMutations.api.test.tsx 的替身模式：把 apiConfig／apiClient 都換掉，
 * 因為要驗的正是「API 模式下 409 的分支」，跟 mock 模式（無 API_BASE_URL）是兩條路徑。
 */

vi.mock('@/lib/apiConfig', () => ({ PORTFOLIO: false, API_BASE_URL: 'http://api.test' }));

const apiFetchMock = vi.fn();
vi.mock('@/lib/apiClient', () => ({ apiFetch: (...args: unknown[]) => apiFetchMock(...args) }));

const { useSettingsController } = await import('./useSettingsController');
const { useUiStore } = await import('@/store/uiStore');
const { useToastStore } = await import('@/store/toastStore');

function jsonResponse(status: number, body: unknown): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

function seedPlatforms(): Platform[] {
  return [
    { id: 'pf-1', name: 'Apex', accounts: [{ id: 'ac-1', name: '50K' }, { id: 'ac-2', name: '100K' }] },
    { id: 'pf-2', name: 'Topstep', accounts: [{ id: 'ac-3', name: 'Combine' }] },
  ];
}

function renderController() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(() => useSettingsController(), { wrapper }).result;
}

describe('useSettingsController — removeAccount/removePlatform 的 409 前端配套（#16）', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
    useUiStore.setState({ platforms: seedPlatforms(), activeAccountIds: ['ac-1'] });
    useToastStore.setState({ messages: [] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('新增標籤等待確認，403 不污染清單，成功後才顯示，刪除失敗仍保留原值', async () => {
    useUiStore.setState({ tagsList: ['old'] });
    const controller = renderController();
    let resolve!: (res: Response) => void;
    apiFetchMock.mockReturnValueOnce(new Promise<Response>((done) => { resolve = done; }));
    const first = controller.current.addTag('new');
    expect(useUiStore.getState().tagsList).toEqual(['old']);
    resolve(jsonResponse(403, {}));
    expect(await first).toMatch(/read-only demo/);
    expect(useUiStore.getState().tagsList).toEqual(['old']);
    apiFetchMock.mockResolvedValueOnce(jsonResponse(204, {}));
    expect(await controller.current.addTag('new')).toBeNull();
    expect(useUiStore.getState().tagsList).toEqual(['old', 'new']);
    apiFetchMock.mockRejectedValueOnce(new Error('offline'));
    expect(await controller.current.removeTag('new')).toMatch(/Couldn't delete/);
    expect(useUiStore.getState().tagsList).toEqual(['old', 'new']);
    apiFetchMock.mockResolvedValueOnce(jsonResponse(204, {}));
    expect(await controller.current.removeTag('new')).toBeNull();
    expect(useUiStore.getState().tagsList).toEqual(['old']);
  });

  it('標籤同步不可越過登入者切換', async () => {
    useUiStore.setState({ tagsList: ['old'] });
    const controller = renderController();
    let resolve!: (res: Response) => void;
    apiFetchMock.mockReturnValueOnce(new Promise<Response>((done) => { resolve = done; }));
    const pending = controller.current.addTag('private');
    useUiStore.getState().setSettings({ platforms: [], tags: ['other'] }, []);
    resolve(jsonResponse(204, {}));
    await pending;
    expect(useUiStore.getState().tagsList).toEqual(['other']);
  });

  it('帳戶失敗保留原名，重試一次更新伺服器確認的欄位', async () => {
    const result = renderController();
    const patch = { name: 'Next', planSize: 65500.5, openedOn: null, stage: 'Funded' } as const;
    apiFetchMock.mockResolvedValueOnce(jsonResponse(500, {}));
    expect(await result.current.updateAccount('ac-1', patch)).toMatch(/Couldn't save/);
    expect(useUiStore.getState().platforms[0].accounts[0]).toEqual({ id: 'ac-1', name: '50K' });
    apiFetchMock.mockResolvedValueOnce(jsonResponse(200, { id: 'ac-1', ...patch, status: 'Active' }));
    expect(await result.current.updateAccount('ac-1', patch)).toBeNull();
    expect(apiFetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(apiFetchMock.mock.calls[1][1].body)).toMatchObject({
      name: 'Next', planSize: 65500.5, stage: 'Funded', clearOpenedOn: true,
    });
    expect(useUiStore.getState().platforms[0].accounts[0]).toEqual({ id: 'ac-1', ...patch, status: 'Active' });
  });

  it('唯讀平台新增與更名顯示正確訊息，清單不會先改名', async () => {
    const result = renderController();
    apiFetchMock.mockResolvedValue(jsonResponse(403, {}));
    expect(await result.current.addPlatform('blocked')).toMatch(/read-only demo/);
    expect(await result.current.renamePlatform('pf-1', 'blocked')).toMatch(/read-only demo/);
    expect(useUiStore.getState().platforms).toEqual(seedPlatforms());
    expect(await result.current.addAccount('pf-1', { name: 'blocked' })).toMatch(/read-only demo/);
  });

  it('removeAccount 遇到 409：帳戶仍在畫面上，顯示後端 detail 的 toast', async () => {
    apiFetchMock.mockResolvedValue(
      jsonResponse(409, { title: '帳戶仍有交易紀錄', detail: '請先刪除該帳戶的交易紀錄，再刪除帳戶。', status: 409 }),
    );

    const result = renderController();
    await act(async () => {
      await result.current.removeAccount('ac-1');
    });

    // 帳戶仍在——沒有樂觀先移除，也沒有「移除又回滾」的中間態需要驗證。
    expect(useUiStore.getState().platforms[0].accounts.some((a) => a.id === 'ac-1')).toBe(true);
    expect(useToastStore.getState().messages.at(-1)?.text).toBe('請先刪除該帳戶的交易紀錄，再刪除帳戶。');
  });

  it('removeAccount 成功：帳戶從畫面上移除，不顯示 toast', async () => {
    apiFetchMock.mockResolvedValue(jsonResponse(204, {}));

    const result = renderController();
    await act(async () => {
      await result.current.removeAccount('ac-1');
    });

    expect(useUiStore.getState().platforms[0].accounts.some((a) => a.id === 'ac-1')).toBe(false);
    expect(useToastStore.getState().messages).toHaveLength(0);
  });

  it('removeAccount 其他失敗（500）：帳戶仍在畫面上，顯示通用失敗文案（不是後端 detail）', async () => {
    apiFetchMock.mockResolvedValue(jsonResponse(500, {}));

    const result = renderController();
    await act(async () => {
      await result.current.removeAccount('ac-1');
    });

    expect(useUiStore.getState().platforms[0].accounts.some((a) => a.id === 'ac-1')).toBe(true);
    expect(useToastStore.getState().messages.at(-1)?.text).toBe("Couldn't delete. Please try again.");
  });

  it('removePlatform 遇到 409：平台仍在畫面上，顯示後端 detail 的 toast', async () => {
    apiFetchMock.mockResolvedValue(
      jsonResponse(409, {
        title: '平台底下帳戶仍有交易紀錄',
        detail: '請先刪除該平台底下帳戶的交易紀錄，再刪除平台。',
        status: 409,
      }),
    );

    const result = renderController();
    await act(async () => {
      await result.current.removePlatform('pf-1');
    });

    expect(useUiStore.getState().platforms.some((p) => p.id === 'pf-1')).toBe(true);
    expect(useToastStore.getState().messages.at(-1)?.text).toBe('請先刪除該平台底下帳戶的交易紀錄，再刪除平台。');
  });

  it('removePlatform 成功：平台從畫面上移除', async () => {
    apiFetchMock.mockResolvedValue(jsonResponse(204, {}));

    const result = renderController();
    await act(async () => {
      await result.current.removePlatform('pf-1');
    });

    expect(useUiStore.getState().platforms.some((p) => p.id === 'pf-1')).toBe(false);
  });

  it('setAccountArchived 失敗（403）：保留原本未封存狀態，顯示示範帳號限制', async () => {
    apiFetchMock.mockResolvedValue(jsonResponse(403, {}));

    const result = renderController();
    await act(async () => {
      await result.current.setAccountArchived('ac-1', true);
    });

    await vi.waitFor(() => expect(useToastStore.getState().messages).toHaveLength(1));
    expect(useUiStore.getState().platforms[0].accounts[0].archivedAt ?? null).toBeNull();
    expect(useToastStore.getState().messages.at(-1)?.text).toMatch(/read-only demo/);
  });

  it('setAccountArchived 取消封存失敗：封存時間回滾成原值，顯示取消封存失敗 toast', async () => {
    const archivedAt = '2026-10-01T00:00:00.000Z';
    useUiStore.getState().updateAccount('ac-1', { archivedAt });
    apiFetchMock.mockResolvedValue(jsonResponse(500, {}));

    const result = renderController();
    await act(async () => {
      await result.current.setAccountArchived('ac-1', false);
    });

    await vi.waitFor(() => expect(useToastStore.getState().messages).toHaveLength(1));
    expect(useUiStore.getState().platforms[0].accounts[0].archivedAt).toBe(archivedAt);
    expect(useToastStore.getState().messages.at(-1)?.text).toBe("Couldn't unarchive the account. Please try again.");
  });

  it('setAccountArchived 成功：維持封存、不顯示 toast', async () => {
    apiFetchMock.mockResolvedValue(jsonResponse(200, { id: 'ac-1', name: '50K', archivedAt: '2026-12-20T01:00:00Z' }));

    const result = renderController();
    await act(async () => {
      await result.current.setAccountArchived('ac-1', true);
    });

    expect(useUiStore.getState().platforms[0].accounts[0].archivedAt).toEqual(expect.any(String));
    expect(useToastStore.getState().messages).toHaveLength(0);
  });

  it('409 但 body 解析不出來：仍顯示可理解的退回文案（不得降級成一般失敗訊息）', async () => {
    apiFetchMock.mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => {
        throw new Error('Unexpected end of JSON input');
      },
    } as unknown as Response);

    const result = renderController();
    await act(async () => {
      await result.current.removeAccount('ac-1');
    });

    expect(useUiStore.getState().platforms[0].accounts.some((a) => a.id === 'ac-1')).toBe(true);
    // 退回前端自己的衝突文案，不是通用失敗文案——409 本身沒有被吞掉。
    expect(useToastStore.getState().messages.at(-1)?.text).toBe(
      'This account still has financial or trade records. Delete those first.',
    );
  });
});
