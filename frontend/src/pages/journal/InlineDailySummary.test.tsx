// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { flushSync } from 'react-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/i18n';
import { useAuthStore } from '@/store/authStore';
import { Topbar } from '@/components/Topbar/Topbar';
import { DailyDraftProvider } from '@/features/journal/DailyDraftProvider';
import { InlineDailySummary } from './DailySummaryEditor';

const save = vi.fn();
let demo = false;
let loading = false;
let stored: { mood: string; notes: string } | null = null;
vi.mock('@/features/journal/useDailySummary', () => ({
  useDailySummary: () => ({ data: stored, isFetched: !loading, isFetching: loading }),
}));
vi.mock('@/features/journal/useDailySummaryMutation', () => ({
  useDailySummaryMutation: () => ({ mutateAsync: save }),
}));
vi.mock('@/features/auth/useIsDemoAccount', () => ({ useIsDemoAccount: () => demo }));

const d1 = '2026-10-22';
const d2 = '2026-10-23';
function mount(withMenu = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const editor = (date: string | null) => (
    <QueryClientProvider client={client}>
      <DailyDraftProvider>
        {withMenu && <Topbar home quickAction={null} />}
        {date && <InlineDailySummary date={date} />}
      </DailyDraftProvider>
    </QueryClientProvider>
  );
  const view = render(editor(d1));
  return { ...view, change: (date: string | null) => view.rerender(editor(date)) };
}

async function tick(ms = 0) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}
const field = () => screen.getByRole('textbox');
const button = (name: string) => screen.getByRole('button', { name });
function edit(html: string) {
  const box = field();
  box.innerHTML = html;
  fireEvent.input(box);
}

describe('首頁每日總結與同次登入中的草稿', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    save.mockReset().mockResolvedValue(undefined);
    demo = false;
    loading = false;
    stored = null;
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

  it('等當次讀取完成才解鎖，保留既有富文字與心情，未修改時不寫入', async () => {
    loading = true;
    stored = { notes: '<p><strong>原本的筆記</strong></p>', mood: 'Patient' };
    const { change } = mount();
    expect(field().getAttribute('aria-readonly')).toBe('true');
    loading = false;
    change(d1);
    expect(field().querySelector('strong')?.textContent).toBe('原本的筆記');
    expect(button('Patient').getAttribute('aria-pressed')).toBe('true');
    change(d2);
    await tick(800);
    expect(save).not.toHaveBeenCalled();
  });

  it('快速切日只寫入原來那天，切回時等舊請求完成，不能以空白蓋掉', async () => {
    let finish!: () => void;
    save.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
    const { change } = mount();
    edit('第一筆');
    fireEvent.click(button('Calm'));
    change(d2);
    expect(field().textContent).toBe('');
    expect(save).toHaveBeenCalledWith({ date: d1, mood: 'Calm', notes: '第一筆' });
    change(d1);
    expect(field().getAttribute('aria-readonly')).toBe('true');
    finish();
    await tick();
    expect(field().textContent).toBe('第一筆');
    expect(button('Calm').getAttribute('aria-pressed')).toBe('true');
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('離開才失敗時，回來可以復原最新草稿且不會靜默重試', async () => {
    const { change } = mount();
    save.mockRejectedValueOnce(new Error('offline'));
    edit('先留在這裡');
    change(null);
    await tick();
    const leave = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
    change(d1);
    await tick(1500);
    expect(field().textContent).toBe('先留在這裡');
    expect(save).toHaveBeenCalledTimes(1);
    fireEvent.click(button('Retry save'));
    await tick();
    expect(save).toHaveBeenCalledTimes(2);
    expect(field().textContent).toBe('先留在這裡');
    const saved = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(saved);
    expect(saved.defaultPrevented).toBe(false);
  });

  it('寫入途中繼續改，失敗後離開再返回仍取最後版本，放棄則載入原值', async () => {
    let reject!: (err: Error) => void;
    save.mockReturnValueOnce(new Promise<void>((_, fail) => { reject = fail; }));
    const { change } = mount();
    edit('在途');
    await tick(700);
    edit('最後版本');
    change(d2);
    reject(new Error('offline'));
    await tick();
    change(d1);
    await tick();
    expect(field().textContent).toBe('最後版本');
    fireEvent.click(button('Discard and leave'));
    fireEvent.click(button('Discard'));
    await tick();
    expect(field().textContent).toBe('');
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('示範試寫後從頭像登出可取消，確認後才結束工作階段', async () => {
    demo = true;
    const logout = vi.spyOn(useAuthStore.getState(), 'logout').mockImplementation(() => {});
    mount(true);
    edit('今天的練習');
    const menu = screen.getByRole('button', { name: /User menu/ });
    fireEvent.click(menu);
    fireEvent.click(button('Log Out'));
    expect(logout).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button('Cancel'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(field().textContent).toBe('今天的練習');
    expect(document.activeElement).toBe(menu);
    fireEvent.click(menu);
    fireEvent.click(button('Log Out'));
    fireEvent.click(button('Discard and log out'));
    expect(logout).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
  });

  it('切頁後才儲存失敗，取消登出回到原日還能手動重試，成功後可直接登出', async () => {
    const logout = vi.spyOn(useAuthStore.getState(), 'logout').mockImplementation(() => {});
    save.mockRejectedValueOnce(new Error('offline'));
    const { change } = mount(true);
    edit('保留這份筆記');
    change(null);
    await tick();
    const menu = screen.getByRole('button', { name: /User menu/ });
    fireEvent.click(menu);
    fireEvent.click(button('Log Out'));
    expect(logout).not.toHaveBeenCalled();
    fireEvent.click(button('Cancel'));
    change(d1);
    await tick();
    expect(field().textContent).toBe('保留這份筆記');
    fireEvent.click(button('Retry save'));
    await tick();
    fireEvent.click(menu);
    fireEvent.click(button('Log Out'));
    expect(logout).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it.each([true, false])('登出前有寫入在途，確認放棄後不可再送第二版（已離開該日 %s）', async (left) => {
    const logout = vi.spyOn(useAuthStore.getState(), 'logout').mockImplementation(() => {});
    let finish!: () => void;
    save.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
    const { change } = mount(true);
    edit('已送出');
    await tick(710);
    edit('未送出');
    if (left) change(null);
    fireEvent.click(screen.getByRole('button', { name: /User menu/ }));
    fireEvent.click(button('Log Out'));
    fireEvent.click(button('Discard and log out'));
    expect(logout).toHaveBeenCalledOnce();
    finish();
    await tick(1500);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])('復原的內容尚未顯示就立刻切日，原稿和心情仍可取回（示範 %s）', async (practice) => {
    demo = practice;
    if (!practice) save.mockRejectedValueOnce(new Error('offline'));
    const { change } = mount();
    edit('切日之前');
    fireEvent.click(button('Patient'));
    change(d2);
    await tick();
    change(d1);
    // 草稿的 Promise 已回應，下一個同步動作比畫面回填先完成。
    await act(async () => {
      await Promise.resolve();
      flushSync(() => change(d2));
    });
    expect(field().textContent).toBe('');
    change(d1);
    await tick();
    expect(field().textContent).toBe('切日之前');
    expect(button('Patient').getAttribute('aria-pressed')).toBe('true');
    expect(save).toHaveBeenCalledTimes(practice ? 0 : 1);
  });

  it('示範可按日試填，跨頁保留，離開工作階段清空，沒有寫入', async () => {
    demo = true;
    const { change, unmount } = mount();
    edit('橫線上的想法');
    fireEvent.click(button('Confident'));
    change(d2);
    expect(field().textContent).toBe('');
    edit('另一日');
    change(null);
    change(d1);
    await tick(800);
    expect(field().textContent).toBe('橫線上的想法');
    expect(button('Confident').getAttribute('aria-pressed')).toBe('true');
    unmount();
    mount();
    expect(field().textContent).toBe('');
    expect(save).not.toHaveBeenCalled();
  });
});
