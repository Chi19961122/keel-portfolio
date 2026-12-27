// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/i18n'; // savedStatus 文案走 i18n，需要 i18n 實例先初始化
import { JournalPage } from './JournalPage';
import { useUiStore } from '@/store/uiStore';
import type { JournalEntry } from '@/lib/journal';
import type { Trade } from '@/types/trade';

/**
 * 攔截的核心是「存檔會不會失敗」，用真正的 mock journal store 測不出失敗路徑
 * （它永遠成功），所以整支 mock 掉 useJournalMutation，由每個測試自己控制
 * mutateAsync 的 resolve / reject——同 JournalModal.test.tsx 的作法。
 */
const mutateAsyncMock = vi.fn();
vi.mock('@/features/journal/useJournalMutation', () => ({
  useJournalMutation: () => ({ mutateAsync: mutateAsyncMock }),
}));

/**
 * 只有「換交易後、新交易的資料查詢還沒落地」這個窗口才測得出卸載 flush 用錯 key 的 bug
 * （真正的 mock journal store 幾乎同步 resolve，逼不出這個窗口），所以整支 mock 掉
 * `useJournal`，用一個 key → 狀態的表自己控制每筆交易的 isFetched／data。
 * 未特別設定的 key 一律當「GET 已落地、沒有已存資料」——維持其餘測試原本的行為。
 */
const journalQueryState = new Map<string, { isFetched: boolean; data: JournalEntry | null }>();
vi.mock('@/features/journal/useJournal', () => ({
  useJournal: (tradeId: string) => journalQueryState.get(tradeId) ?? { isFetched: true, data: null },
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

const tradeB: Trade = { ...trade, id: 't2', sym: 'NQ', date: '2026-07-21' };

function renderPage(t: Trade = trade) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <JournalPage trade={t} />
    </QueryClientProvider>,
  );
}

/**
 * 用假時鐘推進 `ms` 毫秒，並在期間把所有微任務沖乾淨——理由同 JournalModal.test.tsx：
 * 全程假時鐘，不能用 testing-library 的 waitFor/findBy*（內部輪詢也靠 setTimeout）。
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

describe('JournalPage — 離開前攔截未寫入的變更', () => {
  beforeEach(() => {
    mutateAsyncMock.mockReset();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    useUiStore.setState({ tab: 'dashboard', journalPageTrade: trade, journalPageGuard: null });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    useUiStore.setState({ tab: 'dashboard', journalPageTrade: null, journalPageGuard: null });
  });

  it('返回鈕：存檔失敗時，第一次按返回不會真的離開（沒有無聲丟資料）', async () => {
    let rejectSave!: (err: unknown) => void;
    mutateAsyncMock.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectSave = reject;
        }),
    );

    renderPage();
    await waitForEditorReady();

    typeIntoNotes();
    // debounce 700ms 後才會真的觸發存檔。
    await tick(700);

    // 使用者在儲存仍在進行、尚未失敗時就按下返回鈕。
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(useUiStore.getState().journalPageTrade).not.toBeNull();

    // 存檔失敗。
    await act(async () => {
      rejectSave(new Error('network down'));
    });
    await tick(0);

    // 失敗訊息要顯示出來——整頁還在，使用者看得到「還沒存」。
    expect(screen.getByText('Not saved')).toBeTruthy();
    expect(useUiStore.getState().journalPageTrade).not.toBeNull();
  });

  it('返回鈕不能略過儲存失敗，須確認放棄後離開', async () => {
    mutateAsyncMock.mockRejectedValue(new Error('network down'));

    renderPage();
    await waitForEditorReady();

    typeIntoNotes();
    await tick(700);

    expect(screen.getByText('Not saved')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await tick(0);
    expect(useUiStore.getState().journalPageTrade).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Discard and leave' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(useUiStore.getState().journalPageTrade).toBeNull();
    expect(mutateAsyncMock).toHaveBeenCalledTimes(1);
  });

  it('返回鈕：沒有未寫入的變更時，直接離開、不會呼叫存檔', async () => {
    renderPage();
    await waitForEditorReady();

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await tick(0);

    expect(useUiStore.getState().journalPageTrade).toBeNull();
    expect(mutateAsyncMock).not.toHaveBeenCalled();
  });

  it('分頁切換（Topbar 導覽列的 setTab）走同一條攔截路徑：存檔失敗時不會切走', async () => {
    let rejectSave!: (err: unknown) => void;
    mutateAsyncMock.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectSave = reject;
        }),
    );

    renderPage();
    await waitForEditorReady();

    typeIntoNotes();
    await tick(700);

    // 使用者在儲存仍在進行時點了導覽列的另一個分頁。
    act(() => {
      useUiStore.getState().setTab('tradelog');
    });
    expect(useUiStore.getState().tab).toBe('dashboard'); // 還沒切走
    expect(useUiStore.getState().journalPageTrade).not.toBeNull();

    await act(async () => {
      rejectSave(new Error('network down'));
    });
    await tick(0);

    // 存檔失敗：不切分頁、整頁 Journal 仍掛著，讓使用者看得到失敗訊息。
    expect(useUiStore.getState().tab).toBe('dashboard');
    expect(useUiStore.getState().journalPageTrade).not.toBeNull();
    expect(screen.getByText('Not saved')).toBeTruthy();
  });

  it('分頁切換：顯示過失敗後仍要保留筆記', async () => {
    mutateAsyncMock.mockRejectedValue(new Error('network down'));

    renderPage();
    await waitForEditorReady();

    typeIntoNotes();
    await tick(700);
    expect(screen.getByText('Not saved')).toBeTruthy();

    act(() => {
      useUiStore.getState().setTab('tradelog');
    });
    await tick(0);

    expect(useUiStore.getState().tab).toBe('dashboard');
    expect(useUiStore.getState().journalPageTrade).not.toBeNull();
    expect(screen.getByText('我犯了追高的錯誤')).toBeTruthy();
  });

  it('提醒鈴鐺切到另一筆交易（openJournalPage）也走同一條攔截路徑：存檔失敗時不會切走', async () => {
    let rejectSave!: (err: unknown) => void;
    mutateAsyncMock.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectSave = reject;
        }),
    );

    renderPage();
    await waitForEditorReady();

    typeIntoNotes();
    await tick(700);

    act(() => {
      useUiStore.getState().openJournalPage(tradeB);
    });
    // 還沒切到另一筆交易——journalPageTrade 仍是原本那筆。
    expect(useUiStore.getState().journalPageTrade?.id).toBe(trade.id);

    await act(async () => {
      rejectSave(new Error('network down'));
    });
    await tick(0);

    expect(useUiStore.getState().journalPageTrade?.id).toBe(trade.id);
    expect(screen.getByText('Not saved')).toBeTruthy();
  });
});

/**
 * App.tsx:90 的實際結構：`{journalPageTrade ? <JournalPage trade={journalPageTrade} /> : ...}`，
 * 沒有 `key`——換交易時是同一個 JournalPage／JournalEditor 實例原地換 prop，不會卸載重掛。
 * 上面 `renderPage()` 直接塞固定 prop，模擬不出「同一實例換 trade」這件事，
 * 也就測不出「guard 在頁面還開著時被提早清掉」這種反方向的洞——必須用這個 harness。
 */
function Harness() {
  const journalPageTrade = useUiStore((s) => s.journalPageTrade);
  return journalPageTrade ? (
    <JournalPage trade={journalPageTrade} />
  ) : (
    <div data-testid="other-tab">other tab</div>
  );
}

function renderHarness() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <Harness />
    </QueryClientProvider>,
  );
}

describe('JournalPage — guard 不變量：頁面還掛著就不能被提早解除', () => {
  beforeEach(() => {
    mutateAsyncMock.mockReset();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    useUiStore.setState({ tab: 'dashboard', journalPageTrade: trade, journalPageGuard: null });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    useUiStore.setState({ tab: 'dashboard', journalPageTrade: null, journalPageGuard: null });
  });

  it('鈴鐺換交易成功放行後，頁面仍掛著、guard 不能變 null', async () => {
    renderHarness();
    await waitForEditorReady();
    expect(useUiStore.getState().journalPageGuard).not.toBeNull();

    // 沒有未寫入的變更 → guard resolve true → 直接換到 tradeB。
    await act(async () => {
      useUiStore.getState().openJournalPage(tradeB);
    });
    await tick(0);

    expect(useUiStore.getState().journalPageTrade?.id).toBe('t2');
    // 同一個實例，沒有 remount。
    expect(document.querySelector('[contenteditable="true"]')).toBeTruthy();
    // 反例的關鍵斷言：頁面還開著，guard 不該被清掉。
    expect(useUiStore.getState().journalPageGuard).not.toBeNull();
  });

  it('換交易放行之後再切分頁：新交易存檔失敗時仍要被攔下來（不能繞過修補前行為）', async () => {
    renderHarness();
    await waitForEditorReady();

    // 鈴鐺先從 t1 換到 t2（無變更，正常放行）。
    await act(async () => {
      useUiStore.getState().openJournalPage(tradeB);
    });
    await tick(0);
    expect(useUiStore.getState().journalPageTrade?.id).toBe('t2');

    // 在 t2 打字，存檔會卡住後失敗。
    let rejectSave!: (err: unknown) => void;
    mutateAsyncMock.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectSave = reject;
        }),
    );
    typeIntoNotes();
    await tick(700);

    // 使用者切分頁——guard 若被提早清掉，這裡會直接切走。
    act(() => {
      useUiStore.getState().setTab('tradelog');
    });
    expect(useUiStore.getState().tab).toBe('dashboard');
    expect(useUiStore.getState().journalPageTrade).not.toBeNull();
    expect(screen.queryByTestId('other-tab')).toBeNull();

    await act(async () => {
      rejectSave(new Error('network down'));
    });
    await tick(0);

    expect(useUiStore.getState().tab).toBe('dashboard');
    expect(useUiStore.getState().journalPageTrade).not.toBeNull();
    expect(screen.getByText('Not saved')).toBeTruthy();
  });
});

/**
 * #11 跨交易覆寫回歸。原交易必須成功重試才能離開，切換後以新 key 掛載。
 * 刻意延後 t2 的 GET，驗證此時離開也不會把 t1 的內容寫進 t2。
 */
describe('JournalPage — 卸載 flush 只能把內容寫回它真正所屬的 key（#11）', () => {
  beforeEach(() => {
    mutateAsyncMock.mockReset();
    journalQueryState.clear();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    useUiStore.setState({ tab: 'dashboard', journalPageTrade: trade, journalPageGuard: null });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    journalQueryState.clear();
    useUiStore.setState({ tab: 'dashboard', journalPageTrade: null, journalPageGuard: null });
  });

  it('鈴鐺換到 t2、GET 還沒落地就切分頁：flush 絕不能把 t1 的內容寫進 t2 的 key', async () => {
    mutateAsyncMock.mockRejectedValue(new Error('network down'));

    renderHarness();
    await waitForEditorReady();

    typeIntoNotes();
    await tick(700); // t1 存檔失敗，已顯示 Not saved。
    expect(screen.getByText('Not saved')).toBeTruthy();

    // t2 的 journal GET 卡住不落地——模擬使用者切過去那一刻查詢還沒回來。
    journalQueryState.set(tradeB.id, {
      isFetched: false,
      data: null,
    });

    // 失敗後先完成原交易的手動重試，才允許換交易。
    mutateAsyncMock.mockClear().mockResolvedValue(undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Retry save' }));
    await tick();
    await act(async () => {
      useUiStore.getState().openJournalPage(tradeB);
    });
    await tick(0);
    expect(useUiStore.getState().journalPageTrade?.id).toBe('t2');

    // t2 的 GET 還沒落地，使用者就切分頁離開——觸發卸載 flush。
    await act(async () => {
      useUiStore.getState().setTab('tradelog');
    });
    await tick(0);

    expect(useUiStore.getState().tab).toBe('tradelog'); // t2 尚未編輯。
    expect(mutateAsyncMock).toHaveBeenCalledTimes(1);

    const payload = mutateAsyncMock.mock.calls[0][0] as {
      tradeId: string;
      entry: { notes: string };
    };
    // 絕不能用 t2 的 id 送出——這正是複驗者實測到的資料損毀。
    expect(payload.tradeId).not.toBe(tradeB.id);
    // 內容屬於誰就寫誰：只有 t1 主動重試的請求。
    expect(payload.tradeId).toBe(trade.id);
    expect(payload.entry.notes).toContain('我犯了追高的錯誤');
  });
});
