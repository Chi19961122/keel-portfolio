// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/i18n'; // 帳戶／欄位文案走 i18n，需要 i18n 實例先初始化
import { Settings } from './Settings';
import { useUiStore } from '@/store/uiStore';
import type { Platform } from '@/types/trade';

/**
 * #8（#22 同一類殘留缺口）：CSV 匯入與貼上匯入原本都無聲送到 activeAccountIds[0]，
 * 畫面完全沒顯示要匯進哪個帳戶。這裡驗證匯入目的帳戶套用跟 #22 同一條預填規則，
 * 且同一個選擇會管到兩條匯入路徑。
 */
const platforms: Platform[] = [
  {
    id: 'pf-apex',
    name: 'Apex Trader Funding',
    accounts: [
      { id: 'ac-apex-50k', name: 'Apex 50K #1' },
      { id: 'ac-apex-100k', name: 'Apex 100K #2' },
    ],
  },
  {
    id: 'pf-topstep',
    name: 'Topstep',
    accounts: [{ id: 'ac-topstep-50k', name: 'Topstep 50K Combine' }],
  },
];

function renderTradeDataPanel() {
  const scrollTop = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <Settings />
    </QueryClientProvider>,
  );
  scrollTop.mockClear();
  // 切到「Trade data import & export」分頁——預設開啟的是 platforms 分頁。
  fireEvent.click(screen.getByRole('button', { name: 'Trade data import & export' }));
  expect(scrollTop).toHaveBeenCalledWith({ top: 0 });
  return utils;
}

function getImportCsvButton() {
  return screen.getByRole('button', { name: 'Import CSV' }) as HTMLButtonElement;
}

function getPasteImportButton() {
  return screen.getByRole('button', { name: 'Paste Import' }) as HTMLButtonElement;
}

describe('Settings — 匯入目的帳戶（#8）', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('剛好一個帳戶被勾選時預填匯入目的帳戶，兩條匯入路徑都可用', () => {
    useUiStore.setState({ platforms, activeAccountIds: ['ac-apex-50k'] });
    renderTradeDataPanel();

    expect(screen.getByText('Apex Trader Funding · Apex 50K #1')).toBeTruthy();
    expect(screen.queryByText('Select account')).toBeNull();
    expect(getImportCsvButton().disabled).toBe(false);
    expect(getPasteImportButton().disabled).toBe(false);
  });

  it('勾選多個帳戶時不預填，兩條匯入路徑都停用；明確選定帳戶後才放行', () => {
    useUiStore.setState({ platforms, activeAccountIds: ['ac-apex-50k', 'ac-topstep-50k'] });
    renderTradeDataPanel();

    // 不預填：顯示 placeholder，且兩條匯入路徑都被同一個判準擋住。
    expect(screen.getByText('Select account')).toBeTruthy();
    expect(getImportCsvButton().disabled).toBe(true);
    expect(getPasteImportButton().disabled).toBe(true);
    // 匯出與下載範例檔不吃這個判準，維持可用。
    expect((screen.getByRole('button', { name: 'Export CSV' }) as HTMLButtonElement).disabled).toBe(false);

    // 明確選擇帳戶後，兩條匯入路徑同時放行（同一個選擇管兩條路）。
    fireEvent.click(screen.getByText('Select account'));
    const listbox = screen.getByRole('listbox');
    fireEvent.click(within(listbox).getByText('Topstep · Topstep 50K Combine'));

    expect(getImportCsvButton().disabled).toBe(false);
    expect(getPasteImportButton().disabled).toBe(false);
  });
});
