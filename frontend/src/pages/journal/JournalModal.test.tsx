// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/i18n'; // savedStatus 文案走 i18n，需要 i18n 實例先初始化
import { JournalModal } from './JournalModal';
import { mockJournalStore } from '@/lib/mockJournalStore';
import type { Trade } from '@/types/trade';

/**
 * 攔截關閉的核心是「存檔會不會失敗」，用真正的 mockJournalStore 測不出失敗路徑
 * （它永遠成功），所以整支 mock 掉 useJournalMutation，由每個測試自己控制
 * mutateAsync 的 resolve / reject。
 */
let demo = false;
vi.mock('@/features/auth/useIsDemoAccount', () => ({ useIsDemoAccount: () => demo }));
const mutateAsyncMock = vi.fn();
vi.mock('@/features/journal/useJournalMutation', () => ({
  useJournalMutation: () => ({ mutateAsync: mutateAsyncMock }),
}));

const trade: Trade = {
  id: 't1',
  accountId: 'acc1',
  sym: 'ES',
  side: 'Long',
  pnl: 120,
  entry: 4500,
  exit: 4510,
  qty: 1,
  date: '2026-07-20',
  tags: [],
  holdingMinutes: 10,
};

function renderModal(onClose: () => void, startWriting = false) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <JournalModal open trade={trade} onClose={onClose} startWriting={startWriting} />
    </QueryClientProvider>,
  );
}

/**
 * 用假時鐘推進 `ms` 毫秒，並在期間把所有微任務（含 mutateAsync 的 promise 解決／
 * useQuery 的內部排程）沖乾淨。時鐘全程是假的（見 beforeEach），不能用
 * testing-library 的 `waitFor`/`findBy*`——那兩者內部輪詢也是靠 `setTimeout`，
 * 假時鐘不會自動前進，會直接 timeout。
 */
async function tick(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** 等日記查詢就緒（idle 狀態不顯示任何 savedStatus 文字，等初始化 effect 跑完即可）。 */
async function waitForEditorReady() {
  await tick(0);
  expect(document.querySelector('[contenteditable="true"]')).toBeTruthy();
}

function typeIntoNotes() {
  const notesEl = document.querySelector('[contenteditable="true"]') as HTMLElement;
  notesEl.innerHTML = '<p>我犯了追高的錯誤</p>';
  fireEvent.input(notesEl);
}

describe('JournalModal — 關閉前攔截未寫入的變更', () => {
  beforeEach(() => {
    demo = false;
    mutateAsyncMock.mockReset();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('唯讀提醒放在固定標題，直接續寫時仍有草稿複製及離開保護', async () => {
    demo = true;
    renderModal(vi.fn(), true);
    await waitForEditorReady();
    expect(screen.getByRole('dialog', { description: /Read-only demo/ })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Trade notes' }));
    typeIntoNotes();
    await tick(900);
    expect(screen.getByRole('button', { name: 'Copy draft' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Discard and leave' })).toBeTruthy();
    expect(mutateAsyncMock).not.toHaveBeenCalled();
  });

  it('直接書寫的入口等待讀取時不能編輯，移到其他操作後不搶回焦點', async () => {
    renderModal(vi.fn(), true);
    const field = screen.getByRole('textbox', { name: 'Trade notes' });
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute('contenteditable')).toBe('false');
    const expand = screen.getByRole('button', { name: 'Open full page' });
    expand.focus();
    await waitForEditorReady();
    expect(document.activeElement).toBe(expand);
    expect(field.getAttribute('contenteditable')).toBe('true');
    expect(mutateAsyncMock).not.toHaveBeenCalled();
  });

  it('中文輸入法選字時不新增標籤，確認後只新增一次。檢討每列只一個開關', async () => {
    mutateAsyncMock.mockResolvedValue(undefined);
    renderModal(vi.fn());
    await waitForEditorReady();
    const emotion = screen.getByRole('textbox', { name: 'Add emotion' });
    fireEvent.change(emotion, { target: { value: '專注' } });
    fireEvent.keyDown(emotion, { key: 'Enter', isComposing: true });
    expect(screen.queryByRole('button', { name: 'Remove emotion 專注' })).toBeNull();
    expect((emotion as HTMLInputElement).value).toBe('專注');
    fireEvent.keyDown(emotion, { key: 'Enter' });
    expect(screen.getByRole('button', { name: 'Remove emotion 專注' })).toBeTruthy();
    const mistake = screen.getByRole('textbox', { name: 'Add mistake' });
    fireEvent.change(mistake, { target: { value: '提早進場' } });
    fireEvent.keyDown(mistake, { key: 'Enter', keyCode: 229 });
    expect(screen.queryByRole('button', { name: '提早進場' })).toBeNull();
    fireEvent.blur(mistake);
    fireEvent.click(screen.getByRole('button', { name: '提早進場', pressed: false }));
    expect(screen.getByRole('button', { name: '提早進場', pressed: true })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Toggle' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove mistake 提早進場' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Trade notes' }).getAttribute('aria-multiline')).toBe('true');
    for (const name of ['Bold', 'Italic', 'Underline', 'Decrease font size', 'Increase font size']) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
    await tick(800);
    expect(mutateAsyncMock).toHaveBeenCalledOnce();
  });

  it('輸入新標籤後按 Esc 會寫入最後一字，選字中的 Esc 則不關窗', async () => {
    mutateAsyncMock.mockResolvedValue(undefined);
    const close = vi.fn();
    renderModal(close);
    await waitForEditorReady();
    const emotion = screen.getByRole('textbox', { name: 'Add emotion' });
    emotion.focus();
    fireEvent.change(emotion, { target: { value: '  專注  ' } });
    fireEvent.keyDown(emotion, { key: 'Escape', keyCode: 229 });
    await tick();
    expect(close).not.toHaveBeenCalled();
    expect(mutateAsyncMock).not.toHaveBeenCalled();
    fireEvent.keyDown(emotion, { key: 'Escape' });
    await tick();
    expect(mutateAsyncMock).toHaveBeenCalledOnce();
    expect(mutateAsyncMock.mock.calls[0][0].entry.emotions).toEqual(['專注']);
    expect(close).toHaveBeenCalledOnce();
  });

  it('存檔失敗時，第一次按關閉不會真的關閉（沒有無聲丟資料）', async () => {
    let rejectSave!: (err: unknown) => void;
    mutateAsyncMock.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectSave = reject;
        }),
    );

    const onClose = vi.fn();
    renderModal(onClose);
    await waitForEditorReady();

    typeIntoNotes();
    // debounce 700ms 後才會真的觸發存檔。
    await tick(700);

    // 使用者在儲存仍在進行、尚未失敗時就按下關閉鈕。
    fireEvent.click(screen.getByLabelText('Close'));
    expect(onClose).not.toHaveBeenCalled();

    // 存檔失敗。
    await act(async () => {
      rejectSave(new Error('network down'));
    });
    await tick(0);

    // 失敗訊息要顯示出來——彈窗還在，使用者看得到「還沒存」。
    expect(screen.getByText('Not saved')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('存檔失敗後關閉不能丟掉內容，明確重試成功才可離開', async () => {
    mutateAsyncMock.mockRejectedValue(new Error('network down'));

    const onClose = vi.fn();
    renderModal(onClose);
    await waitForEditorReady();

    typeIntoNotes();
    await tick(700);

    expect(screen.getByText('Not saved')).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Close'));
    await tick();
    expect(onClose).not.toHaveBeenCalled();
    expect(mutateAsyncMock).toHaveBeenCalledTimes(1);
    mutateAsyncMock.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Retry save' }));
    await tick();
    expect(mutateAsyncMock).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByLabelText('Close'));
    await tick(0);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('沒有未寫入的變更時，關閉鈕直接關閉、不會呼叫存檔', async () => {
    const onClose = vi.fn();
    renderModal(onClose);
    await waitForEditorReady();

    fireEvent.click(screen.getByLabelText('Close'));
    await tick(0);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mutateAsyncMock).not.toHaveBeenCalled();
  });

  it('Esc 鍵與點擊遮罩外部，走的是同一條攔截路徑（存檔進行中不會關閉）', async () => {
    let rejectSave!: (err: unknown) => void;
    mutateAsyncMock.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectSave = reject;
        }),
    );

    const onClose = vi.fn();
    renderModal(onClose);
    await waitForEditorReady();

    typeIntoNotes();
    await tick(700);

    // Esc
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();

    // 點遮罩外部（Modal 的 overlay onMouseDown）；Modal 已 portal 到 document.body
    // （iOS fixed-in-touch-scroll 修正），所以要從 body 查而不是 render container。
    const overlay = document.body.querySelector('[class*="overlay"]') as HTMLElement;
    fireEvent.mouseDown(overlay);
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => {
      rejectSave(new Error('network down'));
    });
    await tick(0);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('JournalEditor — Clear 可復原（唯一破壞性動作的防護）', () => {
  beforeEach(() => {
    mutateAsyncMock.mockReset();
    mutateAsyncMock.mockResolvedValue(undefined);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('Clear 清空後可復原，復原的內容會再次存檔（不是只還原畫面）', async () => {
    renderModal(vi.fn());
    await waitForEditorReady();

    typeIntoNotes();
    await tick(700); // 原內容先存一次

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    const notesEl = document.querySelector('[contenteditable="true"]') as HTMLElement;
    expect(notesEl.innerHTML).toBe('');
    expect(screen.getByText('Notes cleared')).toBeTruthy();

    // 在留底過期前按復原：畫面內容回來，且下一輪 debounce 把復原的內容寫回去。
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(notesEl.innerHTML).toContain('追高');
    await tick(700);

    const lastPayload = mutateAsyncMock.mock.calls.at(-1)?.[0] as { entry: { notes: string } };
    expect(lastPayload.entry.notes).toContain('追高');
  });

  it('復原列數秒後過期消失（過期視同確認清空）', async () => {
    renderModal(vi.fn());
    await waitForEditorReady();

    typeIntoNotes();
    await tick(700);

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();

    await tick(8000);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('空筆記按 Clear 是 no-op：不彈復原列、也不觸發存檔', async () => {
    renderModal(vi.fn());
    await waitForEditorReady();

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await tick(700);

    expect(screen.queryByText('Notes cleared')).toBeNull();
    expect(mutateAsyncMock).not.toHaveBeenCalled();
  });
});

describe('JournalEditor — 初始 GET 落地前無載入指示（#12）', () => {
  beforeEach(() => {
    mutateAsyncMock.mockReset();
    mutateAsyncMock.mockResolvedValue(undefined);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('GET 空窗期編輯器鎖住（不可編輯），落地後才開放', async () => {
    const onClose = vi.fn();
    renderModal(onClose);

    // 還沒 tick：GET 仍在進行中（queryFn 是 async function，settle 需要一次微任務），
    // 這一刻若編輯器仍可編輯，使用者這時打的字會在下面 GET 落地時被無聲蓋掉。
    const notesElBefore = document.querySelector('[contenteditable]') as HTMLElement;
    expect(notesElBefore).toBeTruthy();
    expect(notesElBefore.getAttribute('contenteditable')).toBe('false');

    await waitForEditorReady();

    const notesElAfter = document.querySelector('[contenteditable]') as HTMLElement;
    expect(notesElAfter.getAttribute('contenteditable')).toBe('true');
  });

  it('GET 失敗時不可用空白內容覆蓋原值，可重試載入', async () => {
    // 逼 mockJournalStore.get 這一次拋錯，模擬 GET 失敗；QueryClient 已設 retry:false，
    // 第一次失敗就直接 settle（isFetched 依 TanStack 定義在成功或失敗都會落地）。
    const getSpy = vi.spyOn(mockJournalStore, 'get').mockImplementationOnce(() => {
      throw new Error('network down');
    });

    const onClose = vi.fn();
    renderModal(onClose);
    await tick(0);

    const notesEl = document.querySelector('[contenteditable]') as HTMLElement;
    expect(notesEl.getAttribute('contenteditable')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Retry loading' }));
    await tick();
    expect(document.querySelector('[contenteditable="true"]')).toBeTruthy();
    expect(mutateAsyncMock).not.toHaveBeenCalled();

    getSpy.mockRestore();
  });
});
