// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/i18n';
import { ApiStatusError } from '@/lib/apiError';
import { DailySummaryEditor, InlineDailySummary } from './DailySummaryEditor';

const save = vi.fn();
const refetch = vi.fn();
let demo = false;
let loadError = false;
let loaded = false;
vi.mock('@/features/journal/useDailySummary', () => ({
  useDailySummary: () => ({ data: null, isFetched: loaded, isError: loadError, refetch }),
}));
vi.mock('@/features/journal/useDailySummaryMutation', () => ({
  useDailySummaryMutation: () => ({ mutateAsync: save }),
}));
vi.mock('@/features/auth/useIsDemoAccount', () => ({ useIsDemoAccount: () => demo }));

function mount() {
  const onClose = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const editor = (open = true) => (
    <QueryClientProvider client={client}>
      <DailySummaryEditor open={open} date="2026-07-08" onClose={onClose} />
    </QueryClientProvider>
  );
  const view = render(editor());
  loaded = true;
  view.rerender(editor());
  return { ...view, onClose, setOpen: (open: boolean) => view.rerender(editor(open)) };
}

async function tick(ms = 0) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

function edit(html: string) {
  const editor = document.querySelector('[contenteditable="true"]') as HTMLElement;
  editor.innerHTML = html;
  fireEvent.input(editor);
}

const button = (name: string) => screen.getByRole('button', { name });

describe('每日總結的第一次修改、失敗復原與儲存順序', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    save.mockReset().mockResolvedValue(undefined);
    demo = false;
    loadError = false;
    loaded = false;
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'clipboard');
    vi.useRealTimers();
  });

  it('原位選日等待載入期間若已轉往其他欄位，讀取完成不應移動焦點和選取範圍', () => {
    const client = new QueryClient();
    const view = render(<><button>Day</button><input defaultValue="ABCD" /></>);
    const trigger = screen.getByRole<HTMLButtonElement>('button', { name: 'Day' });
    trigger.focus();
    const form = () => (
      <>
        <button>Day</button>
        <input defaultValue="ABCD" />
        <QueryClientProvider client={client}>
          <InlineDailySummary date="2026-07-08" focusFrom={{ trigger }} />
        </QueryClientProvider>
      </>
    );
    view.rerender(form());
    const field = screen.getByDisplayValue<HTMLInputElement>('ABCD');
    expect(document.activeElement).toBe(trigger);
    field.focus();
    field.setSelectionRange(1, 3);
    loaded = true;
    view.rerender(form());
    expect(screen.getByRole('textbox', { name: 'Daily notes' }).getAttribute('aria-busy')).toBe('false');
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([1, 3]);
    expect(save).not.toHaveBeenCalled();
  });

  it('空白日只輸入一次便按儲存，必須等待寫入成功', async () => {
    let finish!: () => void;
    save.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve; }));
    const { onClose } = mount();
    edit('<p>第一行</p>');
    fireEvent.click(button('Save'));
    expect(save).toHaveBeenCalledWith({ date: '2026-07-08', notes: '<p>第一行</p>', mood: null });
    expect(onClose).not.toHaveBeenCalled();
    finish();
    await tick();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('只選情緒也會於 700ms 後儲存，不會在初始化寫回空白資料', async () => {
    mount();
    await tick(800);
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(button('Calm'));
    await tick(699);
    expect(save).not.toHaveBeenCalled();
    await tick(1);
    expect(save).toHaveBeenCalledWith({ date: '2026-07-08', notes: null, mood: 'Calm' });
  });

  it('500、斷線與 403 後保留草稿，複製文字和心情，成功後才關閉', async () => {
    save.mockRejectedValueOnce(new ApiStatusError(500, 'failed')).mockRejectedValueOnce(new TypeError('offline'))
      .mockRejectedValueOnce(new ApiStatusError(403, 'forbidden'));
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { onClose } = mount();
    fireEvent.click(button('Calm'));
    edit('<p>保留草稿</p>');
    await tick(700);
    for (let i = 0; i < 2; i++) {
      fireEvent.click(button('Retry save'));
      await tick();
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByText('保留草稿')).toBeTruthy();
    }
    expect(screen.getByText(/No permission to save/)).toBeTruthy();
    expect(screen.queryByText(/read-only demo/i)).toBeNull();
    fireEvent.click(button('Copy draft'));
    await tick();
    expect(writeText.mock.calls[0][0]).toContain('保留草稿');
    expect(writeText.mock.calls[0][0]).toContain('Calm');
    fireEvent.click(button('Retry save'));
    await tick();
    expect(save).toHaveBeenCalledTimes(4);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('取消放棄不丟內容，確認後卸載不再寫入', async () => {
    save.mockRejectedValue(new Error('offline'));
    const { onClose, unmount } = mount();
    edit('待確認');
    await tick(700);
    fireEvent.click(button('Discard and leave'));
    fireEvent.click(button('Cancel'));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('待確認')).toBeTruthy();
    fireEvent.click(button('Discard and leave'));
    expect(screen.getByText('Discard unsaved changes?')).toBeTruthy();
    fireEvent.click(button('Discard'));
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();
    await tick(800);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('前一筆儲存中仍可輸入，最新內容必須依序成功才允許離開', async () => {
    let first!: () => void;
    let last!: () => void;
    save.mockReturnValueOnce(new Promise<void>((resolve) => { first = resolve; }))
      .mockReturnValueOnce(new Promise<void>((resolve) => { last = resolve; }));
    const { onClose } = mount();
    edit('old');
    await tick(700);
    edit('latest');
    fireEvent.click(button('Close'));
    await tick(800);
    expect(save).toHaveBeenCalledTimes(1);
    first();
    await tick();
    expect(onClose).not.toHaveBeenCalled();
    expect(save.mock.calls[1][0].notes).toBe('latest');
    last();
    await tick();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('載入錯誤時鎖住欄位並可重新讀取，避免覆寫既有總結', async () => {
    loadError = true;
    mount();
    expect(document.querySelector('[contenteditable="true"]')).toBeNull();
    fireEvent.click(button('Retry loading'));
    expect(refetch).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
  });

  it('展開逐筆筆記暫時隱藏每日總結，返回時保留失敗草稿和重試入口', async () => {
    save.mockRejectedValue(new Error('offline'));
    const { setOpen } = mount();
    edit('要保留的總結');
    await tick(700);
    setOpen(false);
    expect(screen.queryByText('要保留的總結')).toBeNull();
    setOpen(true);
    await tick();
    expect(screen.getByText('要保留的總結')).toBeTruthy();
    expect(button('Retry save')).toBeTruthy();
    expect(save).toHaveBeenCalledOnce();
  });

  it('剪貼簿被拒時提供可選取的備份，繼續改寫後不顯示過期的複製結果', async () => {
    demo = true;
    const writeText = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    mount();
    edit('第一版');
    fireEvent.click(button('Copy draft'));
    await tick();
    expect((screen.getByRole('textbox', { name: 'Copy draft' }) as HTMLTextAreaElement).value).toContain('第一版');
    edit('第二版');
    expect(screen.queryByRole('textbox', { name: 'Copy draft' })).toBeNull();
    fireEvent.click(button('Copy draft'));
    await tick();
    expect(screen.getByText('Draft copied.')).toBeTruthy();
    fireEvent.click(button('Calm'));
    expect(screen.queryByText('Draft copied.')).toBeNull();
  });

  it('已失敗時再按關閉會帶到復原選項，並在重整前提醒', async () => {
    save.mockRejectedValue(new Error('offline'));
    const { onClose } = mount();
    edit('未寫入');
    await tick(700);
    const retry = button('Retry save');
    const box = retry.parentElement!.parentElement!;
    const scrollIntoView = vi.fn();
    box.scrollIntoView = scrollIntoView;
    fireEvent.click(button('Close'));
    await tick();
    expect(scrollIntoView).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(save).toHaveBeenCalledOnce();
  });

  it('示範帳號先提示，允許試寫及複製但不發送請求', async () => {
    demo = true;
    mount();
    expect(screen.getByRole('dialog', { description: /Read-only demo/ })).toBeTruthy();
    edit('demo');
    await tick(800);
    fireEvent.click(button('Close'));
    await tick();
    expect(button('Copy draft')).toBeTruthy();
    expect(button('Discard and leave')).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });
});
