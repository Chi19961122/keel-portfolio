// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/i18n'; // 帳戶／欄位文案走 i18n，需要 i18n 實例先初始化
import { TransactionModal } from './TransactionModal';
import { useUiStore } from '@/store/uiStore';
import type { Platform } from '@/types/trade';
import type { AccountTransaction } from '@/types/transaction';
import { ApiStatusError } from '@/lib/apiError';

/**
 * #9：跟 AddEditTradeModal.test.tsx 同一個理由整支 mock 掉 useTransactionMutations——
 * 真正的 mock 存放區不會回傳「這次呼叫的參數」，這裡要直接檢查送出的 accountId。
 */
const createMutateMock = vi.fn();
const removeMutateMock = vi.fn();
vi.mock('@/features/transactions/useTransactionMutations', () => ({
  useTransactionMutations: () => ({
    create: { mutate: createMutateMock },
    update: { mutate: vi.fn() },
    remove: { mutate: removeMutateMock },
  }),
}));

/**
 * #9 的裁定（同 AddEditTradeModal 的 #22）：剛好一個帳戶被勾選 → 預填它；
 * 勾 0 個或多於一個 → 不預填，逼使用者明確選擇才能存檔。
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

const editingTx: AccountTransaction = {
  id: 'tx1',
  accountId: 'ac-topstep-50k',
  type: 'eval_fee',
  amount: -50,
  occurredOn: '2026-07-20',
  note: null,
};

function renderModal(props: { initialType?: AccountTransaction['type']; editing?: AccountTransaction | null; onClose?: () => void } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <TransactionModal open initialType={props.initialType} onClose={props.onClose ?? (() => {})} editing={props.editing ?? null} />
    </QueryClientProvider>,
  );
}

function getAccountSelect() {
  return screen.getByRole('combobox', { name: 'Account' }) as HTMLButtonElement;
}

function getSaveButton() {
  return screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
}

/** 填完帳戶以外的其他必填欄位，讓 canSave 只剩「帳戶是否已選」這一個變因。 */
function fillRequiredFieldsExceptAccount() {
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '50' } });
  // occurredOn 開啟即有預設值（今天），不需另外填。
}

describe('TransactionModal — 帳戶欄位（#9，多帳戶不猜）', () => {
  beforeEach(() => {
    useUiStore.setState({ platforms, activeAccountIds: ['ac-apex-50k'] });
    createMutateMock.mockClear();
  });

  afterEach(() => {
    cleanup();
  });

  it('帶入出金後直接試算正額，初始值不會產生放棄確認', () => {
    const close = vi.fn();
    renderModal({ initialType: 'payout', onClose: close });
    expect((screen.getByRole('combobox', { name: 'Type' }) as HTMLButtonElement).value).toBe('payout');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(close).toHaveBeenCalledTimes(1);
    expect(createMutateMock).not.toHaveBeenCalled();
  });

  it('編輯時原始類別優先於篩選，考核戶仍阻擋新增出金', () => {
    const view = renderModal({ initialType: 'payout', editing: editingTx });
    expect((screen.getByRole('combobox', { name: 'Type' }) as HTMLButtonElement).value).toBe('eval_fee');
    view.unmount();
    useUiStore.setState({
      platforms: [{ ...platforms[0], accounts: [{ ...platforms[0].accounts[0], stage: 'Evaluation' }] }],
    });
    renderModal({ initialType: 'payout' });
    fillRequiredFieldsExceptAccount();
    expect(getSaveButton().disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toContain('+$50.00');
  });

  it('剛好一個帳戶被勾選時，新增表單預填該帳戶', () => {
    useUiStore.setState({ activeAccountIds: ['ac-apex-50k'] });
    renderModal();

    expect(getAccountSelect().value).toBe('ac-apex-50k');
  });

  it('勾選多個帳戶時新增表單不預填，且未選帳戶會擋住 Save', () => {
    useUiStore.setState({ activeAccountIds: ['ac-apex-50k', 'ac-topstep-50k'] });
    renderModal();

    // 不預填：select 的值是空字串，畫面上顯示 placeholder，不是任何一個帳戶。
    const select = getAccountSelect();
    expect(select.value).toBe('');
    expect(screen.getByText('Select account')).toBeTruthy();

    fillRequiredFieldsExceptAccount();

    // 帳戶以外全部填齊，Save 仍應是 disabled——唯一缺的是帳戶。
    expect(getSaveButton().disabled).toBe(true);

    // 明確選擇帳戶後，Save 才會放行。
    fireEvent.click(select);
    fireEvent.click(screen.getByRole('option', { name: /Topstep 50K Combine/ }));
    expect(getSaveButton().disabled).toBe(false);

    fireEvent.click(getSaveButton());
    expect(createMutateMock).toHaveBeenCalledTimes(1);
    expect(createMutateMock).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: 'ac-topstep-50k' }),
      expect.anything(),
    );
  });

  it('勾選 0 個帳戶時新增表單同樣不預填（不落到清單上第一個帳戶）', () => {
    useUiStore.setState({ activeAccountIds: [] });
    renderModal();

    expect(getAccountSelect().value).toBe('');
    expect(screen.getByText('Select account')).toBeTruthy();
  });

  it('編輯既有流水時，帳戶欄位帶出原帳戶', () => {
    renderModal({ editing: editingTx });

    expect(getAccountSelect().value).toBe('ac-topstep-50k');
  });

  it('accountId 有值但解不到目前帳戶清單時（例如帳戶清單落地前的種子值），視同未選——顯示 placeholder、不落到清單第一個帳戶、擋 Save（#17）', () => {
    // 模擬競態：activeAccountIds 種子在真正帳戶清單（platforms）落地前已存在，
    // 但這個 id 根本不在目前的 platforms/accounts 清單裡。
    useUiStore.setState({ activeAccountIds: ['ac-ghost'] });
    renderModal();

    const select = getAccountSelect();
    // 核對送出的識別值與畫面上的名稱，避免停用或過期帳戶落到第一列。
    expect(select.value).toBe('');
    expect(screen.getByText('Select account')).toBeTruthy();

    fillRequiredFieldsExceptAccount();
    expect(getSaveButton().disabled).toBe(true);

    fireEvent.click(getSaveButton());
    expect(createMutateMock).not.toHaveBeenCalled();
  });

  it('編輯已刪帳戶的流水時，顯示「帳戶已不存在」而不是靜默落到清單第一個帳戶（#19）', () => {
    // editingGhost.accountId 不在目前的 platforms/accounts 清單裡——模擬帳戶事後被刪除。
    const editingGhost: AccountTransaction = { ...editingTx, accountId: 'ac-deleted' };
    renderModal({ editing: editingGhost });

    const select = getAccountSelect();
    // 核對送出的識別值與畫面上的名稱，避免停用或過期帳戶落到第一列。
    expect(select.value).toBe('');
    expect(select.disabled).toBe(true);
    // 明確講「已不存在」，不是含糊的「請選擇」（那個文案是給新增模式用的）。
    expect(screen.getByText('Account no longer exists')).toBeTruthy();
    expect(screen.queryByText('Select account')).toBeNull();
  });
});

/**
 * 關窗分支：成功才關窗，失敗留在表單上並就地說明（同 AddEditTradeModal 的同名測試）。
 * 舊行為是「送出即關窗」，失敗時表單與內容一起消失、畫面上沒有任何說明。
 */
describe('TransactionModal — 存檔後的關窗分支', () => {
  beforeEach(() => {
    useUiStore.setState({ platforms, activeAccountIds: ['ac-apex-50k'] });
    createMutateMock.mockReset();
    removeMutateMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('金額在編輯時先檢查精度和上限，區分成本及出金的符號，評估中帳戶禁止出金', () => {
    useUiStore.setState({
      platforms: [{ ...platforms[0], accounts: [{ ...platforms[0].accounts[0], stage: 'Evaluation' }] }],
    });
    renderModal();
    const amount = screen.getByRole('spinbutton', { name: 'Amount' });
    for (const raw of ['0.001', '1.005', '1000000.01', '-1']) {
      fireEvent.change(amount, { target: { value: raw } });
      expect(getSaveButton().disabled).toBe(true);
      expect(amount.getAttribute('aria-invalid')).toBe('true');
    }
    fireEvent.change(amount, { target: { value: '80.25' } });
    expect(screen.getByText('-$80.25')).toBeTruthy();
    expect(getSaveButton().disabled).toBe(false);
    fireEvent.click(screen.getByRole('combobox', { name: 'Type' }));
    fireEvent.click(screen.getByRole('option', { name: 'Payout' }));
    expect(screen.getByText('+$80.25')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/Evaluation/);
    expect(getSaveButton().disabled).toBe(true);
  });

  it('刪除核對已入帳金額、帳戶和類型，失敗重試後才關窗', () => {
    const onClose = vi.fn();
    renderModal({ editing: { ...editingTx, amount: -59.25 }, onClose });
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const confirm = within(screen.getByRole('dialog', { name: 'Delete Transaction' }));
    expect(confirm.getByText('Topstep · Topstep 50K Combine')).toBeTruthy();
    expect(confirm.getByText('2026-07-20')).toBeTruthy();
    expect(confirm.getByText('Evaluation Fee')).toBeTruthy();
    expect(confirm.getByText('-$59.25')).toBeTruthy();
    removeMutateMock.mockImplementationOnce((_id, options) => options.onError(new ApiStatusError(403, '唯讀')));
    fireEvent.click(confirm.getByRole('button', { name: 'Delete' }));
    expect(removeMutateMock.mock.calls[0][0]).toBe('tx1');
    expect(confirm.getByRole('alert').textContent).toMatch(/read-only demo/);
    expect(onClose).not.toHaveBeenCalled();
    removeMutateMock.mockImplementationOnce((_id, options) => options.onSuccess());
    fireEvent.click(confirm.getByRole('button', { name: 'Delete' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('成功 → onClose 被呼叫一次', () => {
    createMutateMock.mockImplementation((_vars, options) => options?.onSuccess?.());
    const onClose = vi.fn();
    renderModal({ onClose });
    fillRequiredFieldsExceptAccount();

    fireEvent.click(getSaveButton());

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('請求尚未回來 → 不關窗', () => {
    createMutateMock.mockImplementation(() => {});
    const onClose = vi.fn();
    renderModal({ onClose });
    fillRequiredFieldsExceptAccount();

    fireEvent.click(getSaveButton());

    expect(createMutateMock).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('失敗 → 不關窗、顯示失敗訊息，且填的金額還在', () => {
    createMutateMock.mockImplementation((_vars, options) => options?.onError?.(new TypeError('Failed to fetch')));
    const onClose = vi.fn();
    renderModal({ onClose });
    fillRequiredFieldsExceptAccount();

    fireEvent.click(getSaveButton());

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/Save not confirmed/);
    fireEvent.click(getSaveButton());
    const id = createMutateMock.mock.calls[0][0].requestId;
    expect(id).toMatch(/^[\da-f-]{36}$/);
    expect(createMutateMock.mock.calls[1][0].requestId).toBe(id);
    expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('50');
  });

  it('示範帳號被後端拒絕（403）→ 訊息點名「唯讀示範帳號」', () => {
    createMutateMock.mockImplementation((_vars, options) =>
      options?.onError?.(new ApiStatusError(403, '新增流水失敗：403')));
    const onClose = vi.fn();
    renderModal({ onClose });
    fillRequiredFieldsExceptAccount();

    fireEvent.click(getSaveButton());

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/read-only demo account/);
  });
});
