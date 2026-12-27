// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/i18n'; // 帳戶／欄位文案走 i18n，需要 i18n 實例先初始化
import { AddEditTradeModal } from './AddEditTradeModal';
import { useUiStore } from '@/store/uiStore';
import { ApiStatusError } from '@/lib/apiError';
import type { Platform, Trade } from '@/types/trade';

/**
 * 撞名帳戶測試需要直接檢查送出的 accountId 是哪一個——真正的 mock 交易存放區
 * 不會回傳「這次呼叫的參數」，所以整支 mock 掉 useTradeMutations，跟
 * JournalModal.test.tsx mock useJournalMutation 同一個理由。既有三條測試不受影響：
 * 它們都沒有真的按下 Save 去觸發 mutate。
 */
const createMutateMock = vi.fn();
const updateMutateMock = vi.fn();
const deleteMutateMock = vi.fn();
/** 模擬「新增請求進行中」（useMutation 的 isPending）；預設 false，個別測試自行打開。 */
let createPending = false;
vi.mock('@/features/trades/useTradeMutations', () => ({
  useTradeMutations: () => ({
    create: { mutate: createMutateMock, isPending: createPending },
    update: { mutate: updateMutateMock },
    remove: { mutate: deleteMutateMock },
  }),
}));

/**
 * #22 的設計裁定（見 docs/plans/2026-07-health-check-handoff.md `2）：
 * 剛好一個帳戶被勾選 → 預填它；多於一個 → 不預填，逼使用者明確選擇才能存檔。
 * 這裡用兩個平台、三個帳戶模擬「使用者在多個 prop firm 交易」的情境。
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

const editingTrade: Trade = {
  id: 't1',
  accountId: 'ac-topstep-50k',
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

function renderModal(props: { editing?: Trade | null; onClose?: () => void; initialFocus?: 'entryTime' | 'exitTime' } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AddEditTradeModal open onClose={props.onClose ?? (() => {})} editing={props.editing ?? null} initialFocus={props.initialFocus} />
    </QueryClientProvider>,
  );
}

const symbolField = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'Search symbol…' });
async function chooseSymbol(code: string) {
  fireEvent.click(symbolField());
  fireEvent.click(await screen.findByRole('option', { name: code }));
}
const details = (name: 'Time' | 'Note' | 'Adjust net P&L and fees') => fireEvent.click(screen.getByRole('button', { name }));

/** 填完帳戶以外的其他必填欄位，讓 canSave 只剩「帳戶是否已選」這一個變因。 */
async function fillRequiredFieldsExceptAccount() {
  await chooseSymbol('MES');
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Entry' }), { target: { value: '100' } });
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Exit' }), { target: { value: '110' } });
  // Qty／Date 表單開啟即有預設值（'1'／今天），不需另外填。
}

function getSaveButton() {
  return screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
}

describe('AddEditTradeModal — 帳戶欄位（#22）', () => {
  beforeEach(() => {
    useUiStore.setState({ platforms, activeAccountIds: ['ac-apex-50k'] });
    createMutateMock.mockClear();
    updateMutateMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('選填欄位首次展開才建立，收合後保留原本的輸入節點', async () => {
    renderModal();
    await fillRequiredFieldsExceptAccount();
    expect(document.querySelector('[data-detail] :is(input,textarea)')).toBeNull();
    fireEvent.keyDown(document.querySelector('[data-trade-field=qty]')!, { key: 'Enter' });
    const fee = screen.getByRole('spinbutton', { name: /Charges/ });
    expect(document.activeElement).toBe(fee);
    expect(document.querySelector('input[type=time]')).toBeNull();
    details('Time');
    expect(document.querySelector('input[type=time]')).toBe(document.activeElement);
    expect(document.querySelector('[data-trade-field=charges]')).toBe(fee);
    expect(document.querySelector('[data-trade-field=notes]')).toBeNull();
  });

  it('預設只填價格與口數，選填面板切換不丟草稿也不改寫試算值', async () => {
    renderModal();
    await fillRequiredFieldsExceptAccount();
    expect(screen.getAllByRole('spinbutton')).toHaveLength(3);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Note' })).toBeNull();
    expect(screen.queryByRole('spinbutton', { name: /Charges/ })).toBeNull();
    expect(getSaveButton().getAttribute('aria-disabled')).toBe('false');
    details('Note');
    const note = screen.getByRole('textbox', { name: 'Note' });
    expect(document.activeElement).toBe(note);
    fireEvent.change(note, { target: { value: '盤前' } });
    details('Time');
    expect(screen.queryByRole('textbox', { name: 'Note' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Entry time (optional)'), { target: { value: '09:45' } });
    details('Adjust net P&L and fees');
    const fee = screen.getByRole('spinbutton', { name: /Charges/ });
    fireEvent.change(fee, { target: { value: '-3' } });
    details('Note');
    fireEvent.click(getSaveButton());
    expect(createMutateMock).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(fee);
    fireEvent.change(fee, { target: { value: '3' } });
    details('Adjust net P&L and fees');
    expect(screen.getByText('+$47.00')).toBeTruthy();
    fireEvent.click(getSaveButton());
    expect(createMutateMock.mock.calls[0][0].input).toMatchObject({
      sym: 'MES', charges: 3, pnl: undefined, notes: '盤前', openedAt: expect.any(String),
    });
  });

  it('從報表補出場時間時自動展開並聚焦，不多一次操作', () => {
    renderModal({ editing: editingTrade, initialFocus: 'exitTime' });
    expect(screen.getByRole('button', { name: 'Time', expanded: true })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('Exit time (optional)'));
  });

  it('鍵盤可明確選取部分搜尋結果，收合後不會由殘留查詢送出舊商品', async () => {
    renderModal();
    await fillRequiredFieldsExceptAccount();
    const search = symbolField();
    fireEvent.change(search, { target: { value: 'N' } });
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    const item = document.getElementById(search.getAttribute('aria-activedescendant')!);
    expect(item?.getAttribute('role')).toBe('option');
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(search.value).toBe(item?.textContent);
    fireEvent.change(search, { target: { value: 'zz' } });
    fireEvent.blur(search);
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.click(getSaveButton());
    expect(createMutateMock).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(search);
  });

  it('沒有可預填的歷史商品就直接搜尋，確認後才帶入', async () => {
    renderModal();
    const search = symbolField();
    expect(document.activeElement).toBe(search);
    fireEvent.change(search, { target: { value: 'MES' } });
    const item = await screen.findByRole('option', { name: 'MES', selected: false });
    expect(search.getAttribute('aria-activedescendant')).toBe(item.id);
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(search.value).toBe('MES');
    expect(search.getAttribute('aria-expanded')).toBe('false');
  });

  it('方向分組只念出該按鈕名稱，備註字數使用描述，儲存時聚焦第一個無效欄位', async () => {
    renderModal();
    const group = within(screen.getByRole('group', { name: 'Side' }));
    expect(group.getByRole('button', { name: 'Long', pressed: true })).toBeTruthy();
    fireEvent.click(group.getByRole('button', { name: 'Short' }));
    expect(group.getByRole('button', { name: 'Short', pressed: true })).toBeTruthy();
    details('Note');
    const notes = screen.getByRole('textbox', { name: 'Note' });
    fireEvent.change(notes, { target: { value: 'a'.repeat(201) } });
    expect(notes.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(notes.getAttribute('aria-describedby')!)?.textContent).toContain('201 / 200');
    details('Note');
    await fillRequiredFieldsExceptAccount();
    const entry = screen.getByRole('spinbutton', { name: 'Entry' });
    fireEvent.change(entry, { target: { value: '-1' } });
    fireEvent.click(getSaveButton());
    expect(document.activeElement).toBe(entry);
    expect(document.getElementById(entry.getAttribute('aria-describedby')!)?.textContent).toContain('positive prices');
    fireEvent.change(entry, { target: { value: '100.125' } });
    fireEvent.click(getSaveButton());
    expect(document.activeElement).toBe(notes);
    expect(createMutateMock).not.toHaveBeenCalled();
  });

  it('口數不合法時沒有試算，也不會送出截斷後的數量', async () => {
    renderModal();
    await fillRequiredFieldsExceptAccount();
    await chooseSymbol('MNQ');
    const qty = screen.getByRole('spinbutton', { name: 'Qty' });
    for (const value of ['1.5', '0', '-1', '']) {
      fireEvent.change(qty, { target: { value } });
      fireEvent.click(getSaveButton());
      expect(getSaveButton().getAttribute('aria-disabled')).toBe('true');
      expect(screen.getByText(/positive whole number/)).toBeTruthy();
      expect(screen.queryByText('+$18.66')).toBeNull();
      expect(createMutateMock).not.toHaveBeenCalled();
    }
    fireEvent.change(qty, { target: { value: '2' } });
    details('Adjust net P&L and fees');
    fireEvent.change(screen.getByRole('spinbutton', { name: /Charges/ }), { target: { value: '5' } });
    expect(screen.getByText('+$35.00')).toBeTruthy();
    expect(screen.getByText(/Gross .*40.00.*Fees .*5.00/)).toBeTruthy();
    fireEvent.click(getSaveButton());
    expect(createMutateMock.mock.calls[0][0].input).toMatchObject({ qty: 2, charges: 5 });
  });

  it('剛好一個帳戶被勾選時，新增表單預填該帳戶', async () => {
    useUiStore.setState({ activeAccountIds: ['ac-apex-50k'] });
    renderModal();

    // 帳戶欄位顯示已預填的帳戶標籤，而不是「選擇帳戶」placeholder。
    expect(await screen.findByText('Apex Trader Funding · Apex 50K #1')).toBeTruthy();
    expect(screen.queryByText('Select account')).toBeNull();
  });

  it('勾選多個帳戶時新增表單不預填，且未選帳戶會擋住 Save', async () => {
    useUiStore.setState({ activeAccountIds: ['ac-apex-50k', 'ac-topstep-50k'] });
    renderModal();

    // 不預填：顯示 placeholder，不是任何一個帳戶的名字。
    expect(await screen.findByText('Select account')).toBeTruthy();
    expect(screen.queryByText('Apex Trader Funding · Apex 50K #1')).toBeNull();
    expect(screen.queryByText('Topstep · Topstep 50K Combine')).toBeNull();

    await fillRequiredFieldsExceptAccount();

    // 帳戶以外全部填齊，Save 仍應被擋——唯一缺的是帳戶。
    // 無效態契約改為 aria-disabled＋onClick 守門（點擊點亮缺漏欄位而非毫無反應），
    // 不再用原生 disabled（讀屏拿不到「為什麼存不了」的訊號）。
    expect(getSaveButton().getAttribute('aria-disabled')).toBe('true');

    // 明確選擇帳戶後，Save 才會放行。
    fireEvent.click(screen.getByText('Select account'));
    const listbox = screen.getByRole('listbox');
    fireEvent.click(within(listbox).getByText('Topstep · Topstep 50K Combine'));

    expect(getSaveButton().getAttribute('aria-disabled')).toBe('false');
  });

  it('編輯既有交易時，帳戶欄位帶出正確帳戶，且是可改的下拉框（後端已接受選填 accountId）', async () => {
    renderModal({ editing: editingTrade });

    // editingTrade.accountId = 'ac-topstep-50k' → 應預填 Topstep 的標籤（陳述事實，非猜測）。
    const value = await screen.findByText('Topstep · Topstep 50K Combine');
    expect(value).toBeTruthy();

    // 可改：點下去會跳出選單，且列出使用者全部帳戶。
    fireEvent.click(value);
    const listbox = screen.getByRole('listbox');
    expect(within(listbox).getByText('Apex Trader Funding · Apex 50K #1')).toBeTruthy();
  });

  it('撞名帳戶：選第二個「50K」，送出的必須是第二個帳戶的 id（#22 verify-account 驗收 REFUTED 第二輪反例的直接還原）', async () => {
    // 同一平台底下兩個同名帳戶——DB 不擋帳戶同名（見 database/DATABASE_SCHEMA.md），
    // 舊版 label→id 反查（Array.find 取第一個相符）會把兩個都解成 ac-dup-1。
    const duplicatePlatforms: Platform[] = [
      {
        id: 'pf-apex',
        name: 'Apex Trader Funding',
        accounts: [
          { id: 'ac-dup-1', name: '50K' },
          { id: 'ac-dup-2', name: '50K' },
        ],
      },
    ];
    // 勾兩個帳戶：套 #22 預填規則不會預填，逼使用者手動選一次。
    useUiStore.setState({ platforms: duplicatePlatforms, activeAccountIds: ['ac-dup-1', 'ac-dup-2'] });
    renderModal();

    await fillRequiredFieldsExceptAccount();

    fireEvent.click(await screen.findByText('Select account'));
    const listbox = screen.getByRole('listbox');
    // 消歧後兩個選項各自唯一（(1)／(2) 尾碼），可以精準點到「第二個」。
    expect(within(listbox).getByText('Apex Trader Funding · 50K (1)')).toBeTruthy();
    fireEvent.click(within(listbox).getByText('Apex Trader Funding · 50K (2)'));

    fireEvent.click(getSaveButton());

    expect(createMutateMock).toHaveBeenCalledTimes(1);
    expect(createMutateMock).toHaveBeenCalledWith(expect.objectContaining({ accountId: 'ac-dup-2' }), expect.anything());
  });

  it('連鎖撞名（兩個「50K」＋一個手動命名「50K (1)」）：選第三列，送出的必須是第三個帳戶的 id，且不觸發 React duplicate key 警告（#22 verify-account 驗收 REFUTED 第三輪反例的直接還原）', async () => {
    // 驗收者的殺手情境：單輪加尾碼會把前兩個「50K」消歧成「50K (1)」／「50K (2)」，
    // 但第三個帳戶剛好手動命名成「50K (1)」——單輪消歧會讓第一個帳戶跟第三個帳戶撞名，
    // 選第三列送出的卻是第一個帳戶的 id。固定點迭代（見 lib/accountLabel.ts）必須把
    // 這個連鎖撞名也解開；選擇本身改走 Dropdown 的值型 API，即使消歧仍有殘留也不影響
    // 送出的 id 是否正確——這裡兩者都要驗到。
    const killerPlatforms: Platform[] = [
      {
        id: 'pf-apex',
        name: 'Apex Trader Funding',
        accounts: [
          { id: 'ac-dup-1', name: '50K' },
          { id: 'ac-dup-2', name: '50K' },
          { id: 'ac-dup-3', name: '50K (1)' },
        ],
      },
    ];
    useUiStore.setState({ platforms: killerPlatforms, activeAccountIds: ['ac-dup-1', 'ac-dup-2', 'ac-dup-3'] });

    // 監看 console.error：React 的 duplicate key 警告會透過它輸出，斷言從未出現過
    // 「same key」字樣（不斷言完全零呼叫——jsdom 環境本身可能因不相關原因印錯誤，
    // 那不是這條測試要驗的東西）。
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    renderModal();
    await fillRequiredFieldsExceptAccount();

    fireEvent.click(await screen.findByText('Select account'));
    const listbox = screen.getByRole('listbox');
    const optionTexts = within(listbox)
      .getAllByRole('option')
      .map((el) => el.textContent);
    // 三個選項的顯示文字必須互不相同——消歧沒有殘留撞名。
    expect(new Set(optionTexts).size).toBe(3);

    // 點第三列（畫面上排在最後、對應 ac-dup-3）。
    const thirdOption = within(listbox).getAllByRole('option')[2];
    fireEvent.click(thirdOption);

    fireEvent.click(getSaveButton());

    expect(createMutateMock).toHaveBeenCalledTimes(1);
    expect(createMutateMock).toHaveBeenCalledWith(expect.objectContaining({ accountId: 'ac-dup-3' }), expect.anything());

    const duplicateKeyWarned = consoleErrorSpy.mock.calls.some((args) =>
      args.some((arg) => typeof arg === 'string' && arg.includes('same key')),
    );
    expect(duplicateKeyWarned).toBe(false);

    consoleErrorSpy.mockRestore();
  });

  it.each([['MNQ', 'NQ', 20], ['MES', 'ES', 50], ['MYM', 'YM', 5]] as const)(
    '%s 不可搶先套用 %s 的搜尋，確認前停用預覽與儲存，Enter 確認後顯示點值',
    async (micro, full, price) => {
      renderModal();
      await fillRequiredFieldsExceptAccount();
      await chooseSymbol(micro);
      const search = symbolField();
      fireEvent.change(search, { target: { value: ' ' + full.toLowerCase() + ' ' } });
      const exact = screen.getByRole('option', { name: full });
      expect(exact.parentElement?.firstElementChild).toBe(exact);
      expect(getSaveButton().getAttribute('aria-disabled')).toBe('true');
      fireEvent.keyDown(search, { key: 'Enter', isComposing: true });
      expect(search.value.trim()).toBe(full.toLowerCase());
      fireEvent.keyDown(search, { key: 'Enter' });
      expect(search.value).toBe(full);
      expect(search.getAttribute('aria-expanded')).toBe('false');
      expect(screen.getByText('$' + price + ' / point')).toBeTruthy();
      if (full === 'NQ') expect(screen.getByText('+$195.72')).toBeTruthy();
      fireEvent.click(getSaveButton());
      expect(createMutateMock.mock.calls.at(-1)?.[0].input.sym).toBe(full);
    },
  );

  it('查無商品與不完整代碼不會改寫選取或儲存，Esc 清除搜尋但保留表單', async () => {
    const close = vi.fn();
    renderModal({ onClose: close });
    await fillRequiredFieldsExceptAccount();
    const search = symbolField();
    for (const value of ['N', 'XYZ']) {
      fireEvent.change(search, { target: { value } });
      fireEvent.keyDown(search, { key: 'Enter' });
      fireEvent.click(getSaveButton());
      expect(createMutateMock).not.toHaveBeenCalled();
    }
    expect(screen.getByText(/No matching symbol.*MES/).getAttribute('role')).toBe('status');
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(close).not.toHaveBeenCalled();
    expect(search.value).toBe('MES');
    fireEvent.click(getSaveButton());
    expect(createMutateMock.mock.calls[0][0].input.sym).toBe('MES');
  });

  it('未識別的舊商品可以保留原始金額，不可顯示錯誤的 1 倍試算', async () => {
    renderModal({ editing: { ...editingTrade, sym: 'XYZ' } });
    expect(await screen.findByText(/No contract specifications/)).toBeTruthy();
    expect(screen.queryByText(/\+\$10\.00/)).toBeNull();
    expect(getSaveButton().getAttribute('aria-disabled')).toBe('false');
    details('Adjust net P&L and fees');
    fireEvent.change(screen.getByRole('spinbutton', { name: /P&L/ }), { target: { value: '' } });
    expect(getSaveButton().getAttribute('aria-disabled')).toBe('true');
  });

  it('accountId 有值但解不到目前帳戶清單時（例如帳戶清單落地前的種子值），Dropdown 顯示 placeholder 而非原始 id 字串，且擋住 Save（#17）', async () => {
    // 模擬競態：activeAccountIds 種子在真正帳戶清單（platforms）落地前已存在，
    // 但這個 id 根本不在目前的 platforms/accounts 清單裡——Dropdown 找不到相符選項
    // 時的舊行為是 fallback 顯示原始 value，對帳戶這種欄位等於顯示一串看不懂的 id。
    useUiStore.setState({ activeAccountIds: ['ac-ghost'] });
    renderModal();

    expect(await screen.findByText('Select account')).toBeTruthy();
    expect(screen.queryByText('ac-ghost')).toBeNull();

    await fillRequiredFieldsExceptAccount();
    // 契約改 aria-disabled（見上一個測試的說明）；「真的存不進去」由下面的點擊斷言把關。
    expect(getSaveButton().getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(getSaveButton());
    expect(createMutateMock).not.toHaveBeenCalled();
  });
});

/**
 * T15：編輯模式送出的 `accountId`。
 *
 * 「帳戶有沒有被改」的判準只存在於 `handleSave`（`accountId !== editing.accountId`），
 * 所以驗證點就是「mutate 的參數裡到底有沒有 accountId」——這是資料真的會不會被搬走的分岔口。
 */
describe('AddEditTradeModal — 編輯模式送出的 accountId', () => {
  beforeEach(() => {
    useUiStore.setState({ platforms, activeAccountIds: ['ac-topstep-50k'] });
    updateMutateMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  /** 取得 update.mutate 第一次呼叫的變數物件。 */
  function firstUpdateVars() {
    expect(updateMutateMock).toHaveBeenCalledTimes(1);
    return updateMutateMock.mock.calls[0][0] as { id: string; accountId?: string };
  }

  it('僅改備註保留多個標籤、原始時間、券商淨額與費用', async () => {
    const editing: Trade = {
      ...editingTrade, tags: ['news', 'trend'], pnlSource: 'provided', pnl: 98.75, charges: 3.41,
      openedAt: '2026-07-20T23:58:45.123+08:00', closedAt: '2026-07-21T00:08:16+08:00',
    };
    renderModal({ editing });
    await screen.findByText('+$98.75');
    details('Note');
    fireEvent.change(screen.getByRole('textbox', { name: 'Note' }), { target: { value: '記下一句' } });
    fireEvent.click(getSaveButton());
    expect(updateMutateMock.mock.calls[0][0].input).toMatchObject({
      tags: editing.tags, pnl: 98.75, charges: 3.41, notes: '記下一句',
      openedAt: editing.openedAt, closedAt: editing.closedAt,
    });
  });

  it('最小八位小數的報價可直接編輯備註，不會變成表單拒絕的科學記號', async () => {
    renderModal({ editing: { ...editingTrade, entry: 0.00000012, exit: 0.00000013 } });
    await screen.findByText('Topstep · Topstep 50K Combine');
    fireEvent.click(getSaveButton());
    expect(updateMutateMock).toHaveBeenCalledOnce();
    expect(updateMutateMock.mock.calls[0][0].input).toMatchObject({ entry: 0.00000012, exit: 0.00000013 });
  });

  it('已選隔日平倉後修正時間，仍可見勾選狀態並改回當日', async () => {
    renderModal({ editing: editingTrade });
    await screen.findByText('Topstep · Topstep 50K Combine');
    details('Time');
    const [open, close] = document.querySelectorAll<HTMLInputElement>('input[type="time"]');
    fireEvent.change(open, { target: { value: '09:03' } });
    fireEvent.change(close, { target: { value: '09:02' } });
    const toggle = () => screen.getByRole('checkbox', { name: /Closed next day/ });
    fireEvent.click(toggle());
    fireEvent.change(close, { target: { value: '09:05' } });
    fireEvent.click(toggle());
    fireEvent.click(getSaveButton());
    const { openedAt, closedAt } = updateMutateMock.mock.calls[0][0].input;
    expect(Date.parse(closedAt) - Date.parse(openedAt)).toBe(120000);
  });

  it('改價格必須選擇保留或重新試算才送出', async () => {
    renderModal({ editing: editingTrade });
    await screen.findByText('$50 / point');
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Exit' }), { target: { value: '4502' } });
    fireEvent.click(getSaveButton());
    expect(updateMutateMock).not.toHaveBeenCalled();
    const amounts = screen.getByRole('group', { name: /Original \+\$120\.00.*Recalculated \+\$95\.72.*-\$24\.28/ });
    expect(within(amounts).getByText('Δ -$24.28')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Recalculate' }));
    expect(screen.getByText('+$95.72', { selector: 'strong' }).closest('[aria-live="polite"]')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Recalculate', pressed: true }).textContent).toContain('+$95.72');
    fireEvent.click(getSaveButton());
    expect(updateMutateMock.mock.calls[0][0].input).toMatchObject({ recalculatePnl: true, exit: 4502 });
    expect(updateMutateMock.mock.calls[0][0].input.pnl).toBeUndefined();
  });

  it('編輯原本沒有標籤的舊交易時仍顯示無標籤', async () => {
    renderModal({ editing: editingTrade });
    const tag = await screen.findByRole('combobox', { name: 'Strategy' });
    expect(tag.getAttribute('aria-description')).toBe('No strategy');
    fireEvent.click(getSaveButton());
    expect(updateMutateMock.mock.calls[0][0].input.tags).toEqual([]);
  });

  it('移除主要標籤時保留同筆其他標籤，連已不在目錄內的標籤也能取消', async () => {
    renderModal({ editing: { ...editingTrade, tags: ['Retired setup', 'Review'] } });
    const tag = await screen.findByRole('combobox', { name: 'Strategy' });
    expect(tag.textContent).toBe('Retired setup');
    fireEvent.click(tag);
    fireEvent.click(screen.getByRole('option', { name: 'No primary strategy' }));
    fireEvent.click(tag);
    expect(screen.getByRole('option', { name: 'Retired setup', selected: false })).toBeTruthy();
    fireEvent.keyDown(tag, { key: 'Escape' });
    fireEvent.click(getSaveButton());
    expect(updateMutateMock.mock.calls[0][0].input.tags).toEqual(['Review']);
  });

  it('舊的次要策略可改選為主策略，再取消時不會殘留重複項', async () => {
    renderModal({ editing: { ...editingTrade, tags: ['news', 'Retired setup', 'Review', 'manual'] } });
    const tag = await screen.findByRole('combobox', { name: 'Strategy' });
    fireEvent.click(tag);
    fireEvent.click(screen.getByRole('option', { name: 'Review' }));
    expect(tag.textContent).toBe('Review');
    fireEvent.click(tag);
    fireEvent.click(screen.getByRole('option', { name: 'No strategy' }));
    fireEvent.click(getSaveButton());
    expect(updateMutateMock.mock.calls[0][0].input.tags).toEqual(['news', 'manual']);
  });

  it('策略與事件先變更再還原，只有變動期間會要求確認放棄', async () => {
    const close = vi.fn();
    renderModal({ editing: { ...editingTrade, tags: ['trend', 'earnings', 'news', 'Retired setup'] }, onClose: close });
    const strategy = await screen.findByRole('combobox', { name: 'Strategy' });
    const market = screen.getByRole('combobox', { name: 'Market events' });
    function selectOption(control: HTMLElement, name: string) {
      fireEvent.click(control);
      fireEvent.click(screen.getByRole('option', { name }));
    }
    selectOption(strategy, 'No primary strategy');
    selectOption(market, 'News');
    fireEvent.keyDown(market, { key: 'Escape' });
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    selectOption(strategy, 'Trend');
    selectOption(market, 'News · Earnings');
    fireEvent.keyDown(market, { key: 'Escape' });
    expect(close).toHaveBeenCalledOnce();
    expect(updateMutateMock).not.toHaveBeenCalled();
  });

  it('帳戶選單打開時 Esc 和按下遮罩只收起選單，下一次才可關閉表單', async () => {
    const close = vi.fn();
    renderModal({ editing: editingTrade, onClose: close });
    const account = await screen.findByRole('combobox', { name: 'Account' });
    const overlay = screen.getByRole('dialog').parentElement!;
    fireEvent.click(account);
    fireEvent.keyDown(account, { key: 'Escape', isComposing: true });
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.keyDown(account, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(account);
    fireEvent.mouseDown(overlay);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(close).not.toHaveBeenCalled();
    fireEvent.mouseDown(overlay);
    expect(close).toHaveBeenCalledOnce();
  });

  it('沒有動帳戶下拉就存檔：mutate 參數不得帶 accountId', async () => {
    renderModal({ editing: editingTrade });
    await screen.findByText('Topstep · Topstep 50K Combine');

    fireEvent.click(getSaveButton());

    const vars = firstUpdateVars();
    expect(vars.id).toBe('t1');
    expect(vars.accountId).toBeUndefined();
  });

  it('改選另一個帳戶再存檔：mutate 參數帶新帳戶的 id', async () => {
    renderModal({ editing: editingTrade });

    fireEvent.click(await screen.findByText('Topstep · Topstep 50K Combine'));
    const listbox = screen.getByRole('listbox');
    fireEvent.click(within(listbox).getByText('Apex Trader Funding · Apex 100K #2'));

    fireEvent.click(getSaveButton());

    expect(firstUpdateVars().accountId).toBe('ac-apex-100k');
  });

  it('交易的帳戶已被刪除（解析不到選項）時：顯示「帳戶已不存在」，仍可改其他欄位存檔，且不帶 accountId', async () => {
    const ghostTrade: Trade = { ...editingTrade, accountId: 'ac-deleted' };
    renderModal({ editing: ghostTrade });

    // 不得靜默取第一個選項——必須明說帳戶已不存在。
    expect(await screen.findByText('Account no longer exists')).toBeTruthy();
    expect(screen.queryByText('Apex Trader Funding · Apex 50K #1')).toBeNull();
    expect(screen.queryByText('ac-deleted')).toBeNull();

    // 只改價格：Save 不得被帳戶擋住。
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Entry' }), { target: { value: '4600' } });
    fireEvent.click(screen.getByRole('button', { name: 'Keep original' }));
    expect(getSaveButton().getAttribute('aria-disabled')).toBe('false');
    fireEvent.click(getSaveButton());

    expect(firstUpdateVars().accountId).toBeUndefined();
  });
});

/**
 * 關窗分支：**成功才關窗，失敗留在表單上並就地說明原因**。
 *
 * 舊行為是「送出即關窗」（新增連結果都不等、編輯失敗也照關）——失敗時使用者看到的是
 * 視窗關了、清單沒變、填的內容不見，而畫面上沒有任何說明。用示範帳號實測到的就是這個：
 * POST 回 403，表單直接消失。
 */
describe('AddEditTradeModal — 存檔後的關窗分支', () => {
  beforeEach(() => {
    useUiStore.setState({ platforms, activeAccountIds: ['ac-topstep-50k'] });
    updateMutateMock.mockReset();
    createMutateMock.mockReset();
    deleteMutateMock.mockReset();
    createPending = false;
  });

  afterEach(() => {
    cleanup();
  });

  it('確認刪除使用原始帳戶、日期與損益，失敗保留表單，重試成功才關閉', async () => {
    const onClose = vi.fn();
    renderModal({ editing: { ...editingTrade, pnl: -120.5 }, onClose });
    await screen.findByText('Topstep · Topstep 50K Combine');
    const form = screen.getByRole('dialog');
    fireEvent.change(within(form).getByRole('spinbutton', { name: 'Exit' }), { target: { value: '4699' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Delete' }));
    const confirm = within(screen.getByRole('dialog', { name: 'Delete Trade' }));
    expect(confirm.getByRole('button', { name: 'Cancel' })).toBe(document.activeElement);
    expect(confirm.getByText('Topstep · Topstep 50K Combine')).toBeTruthy();
    expect(confirm.getByText('2026-07-20')).toBeTruthy();
    expect(confirm.getByText('-$120.50')).toBeTruthy();
    deleteMutateMock.mockImplementationOnce((_id, options) => options.onError(new ApiStatusError(500, '失敗')));
    fireEvent.click(confirm.getByRole('button', { name: 'Delete' }));
    expect(deleteMutateMock.mock.calls[0][0]).toBe('t1');
    expect(confirm.getByRole('alert').textContent).toMatch(/Couldn't delete/);
    expect(onClose).not.toHaveBeenCalled();
    deleteMutateMock.mockImplementationOnce((_id, options) => options.onSuccess());
    fireEvent.click(confirm.getByRole('button', { name: 'Delete' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('成功 → onClose 被呼叫一次', async () => {
    updateMutateMock.mockImplementation((_vars, options) => options?.onSuccess?.());
    const onClose = vi.fn();
    renderModal({ editing: editingTrade, onClose });
    await screen.findByText('Topstep · Topstep 50K Combine');

    fireEvent.click(getSaveButton());

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('編輯失敗（例如 500）→ 不關窗，就地顯示失敗訊息', async () => {
    updateMutateMock.mockImplementation((_vars, options) =>
      options?.onError?.(new ApiStatusError(500, '更新交易失敗：500')));
    const onClose = vi.fn();
    renderModal({ editing: editingTrade, onClose });
    await screen.findByText('Topstep · Topstep 50K Combine');

    fireEvent.click(getSaveButton());

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/Couldn't save/);
  });

  it('新增成功 → onClose 被呼叫一次', async () => {
    createMutateMock.mockImplementation((_vars, options) => options?.onSuccess?.());
    const onClose = vi.fn();
    renderModal({ onClose });
    await fillRequiredFieldsExceptAccount();

    fireEvent.click(getSaveButton());

    expect(createMutateMock).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('新增請求尚未回來 → 不關窗（不再是「送出即關窗」）', async () => {
    // mutate 被呼叫但 onSuccess／onError 都還沒觸發＝請求在路上。
    createMutateMock.mockImplementation(() => {});
    const onClose = vi.fn();
    renderModal({ onClose });
    await fillRequiredFieldsExceptAccount();

    fireEvent.click(getSaveButton());

    expect(createMutateMock).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('新增失敗（例如斷線）→ 不關窗、顯示失敗訊息，且填的內容還在', async () => {
    createMutateMock.mockImplementation((_vars, options) => options?.onError?.(new TypeError('Failed to fetch')));
    const onClose = vi.fn();
    renderModal({ onClose });
    await fillRequiredFieldsExceptAccount();

    fireEvent.click(getSaveButton());

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/Save not confirmed/);
    fireEvent.click(getSaveButton());
    const id = createMutateMock.mock.calls[0][0].requestId;
    expect(id).toMatch(/^[\da-f-]{36}$/);
    expect(createMutateMock.mock.calls[1][0].requestId).toBe(id);
    cleanup();
    renderModal();
    await fillRequiredFieldsExceptAccount();
    fireEvent.click(getSaveButton());
    expect(createMutateMock.mock.calls[2][0].requestId).not.toBe(id);
    // 內容原封不動：使用者修好問題後可以直接再按一次 Save，不必重填。
    expect((screen.getByRole('spinbutton', { name: 'Entry' }) as HTMLInputElement).value).toBe('100');
    expect((screen.getByRole('spinbutton', { name: 'Exit' }) as HTMLInputElement).value).toBe('110');
  });

  it('示範帳號被後端拒絕（403）→ 不關窗，訊息點名「唯讀示範帳號」而不是通用的儲存失敗', async () => {
    createMutateMock.mockImplementation((_vars, options) =>
      options?.onError?.(new ApiStatusError(403, '新增交易失敗：403')));
    const onClose = vi.fn();
    renderModal({ onClose });
    await fillRequiredFieldsExceptAccount();

    fireEvent.click(getSaveButton());

    expect(onClose).not.toHaveBeenCalled();
    const alert = screen.getByRole('alert').textContent ?? '';
    expect(alert).toMatch(/read-only demo account/);
    expect(alert).not.toMatch(/Couldn't save/);
  });

  it('失敗後再按一次 Save 且成功 → 關窗', async () => {
    createMutateMock.mockImplementationOnce((_vars, options) => options?.onError?.(new Error('boom')));
    createMutateMock.mockImplementationOnce((_vars, options) => options?.onSuccess?.());
    const onClose = vi.fn();
    renderModal({ onClose });
    await fillRequiredFieldsExceptAccount();

    fireEvent.click(getSaveButton());
    expect(screen.getByRole('alert')).toBeTruthy();

    fireEvent.click(getSaveButton());
    expect(createMutateMock).toHaveBeenCalledTimes(2);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('請求進行中（isPending）再按 Save → 不會送出第二筆', async () => {
    createPending = true;
    renderModal();
    await fillRequiredFieldsExceptAccount();

    fireEvent.click(getSaveButton());

    expect(createMutateMock).not.toHaveBeenCalled();
    expect(getSaveButton().getAttribute('aria-disabled')).toBe('true');
  });
});
