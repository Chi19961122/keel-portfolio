// @vitest-environment jsdom
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { Settings } from './settings/Settings';
import { AddEditTradeModal } from './tradeLog/AddEditTradeModal';
import { PasteImportModal } from './tradeLog/PasteImportModal';
import { TransactionModal } from './funding/TransactionModal';

vi.mock('@/features/auth/useIsDemoAccount', () => ({ useIsDemoAccount: () => true }));

const account = { id: 'ac', name: 'Trial' };
const notice = /Read-only demo/;
const save = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
const close = vi.fn();

function openDialog(element: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
}

beforeEach(() => {
  close.mockClear();
  useUiStore.setState({
    platforms: [{ id: 'pf', name: 'Platform', accounts: [account] }],
    activeAccountIds: [account.id],
    tagsList: ['pullback', 'opening range'],
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('示範帳號試填', () => {
  it('交易可以試算，不能儲存，對話框讀得到原因', async () => {
    openDialog(<AddEditTradeModal open onClose={close} editing={null} />);
    fireEvent.click(screen.getByRole('combobox', { name: 'Search symbol…' }));
    fireEvent.click(await screen.findByRole('option', { name: '6E' }));
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Entry' }), { target: { value: '1.1' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Exit' }), { target: { value: '1.10005' } });
    expect(await screen.findByText('+$1.97')).toBeTruthy();
    expect(save().disabled).toBe(true);
    expect(screen.getByRole('dialog', { description: notice })).toBeTruthy();
    fireEvent.click(save());
    expect(close).not.toHaveBeenCalled();
  });

  it('手機只試算時從唯一關閉鈕離開，保留捨棄確認', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('max-width'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }));
    openDialog(<AddEditTradeModal open onClose={close} editing={null} />);
    fireEvent.click(screen.getByRole('combobox', { name: 'Search symbol…' }));
    fireEvent.click(await screen.findByRole('option', { name: '6E' }));
    expect(save().disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('帳本可以試填，儲存和確認刪除都停用', () => {
    openDialog(<TransactionModal open onClose={close} editing={{
      id: 'tx1', accountId: account.id, type: 'eval_fee', amount: -20, occurredOn: '2026-07-20', note: null,
    }} />);
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '12.38' } });
    expect(screen.getByText('-$12.38')).toBeTruthy();
    expect(save().disabled).toBe(true);
    expect(screen.getByRole('dialog', { description: notice })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    checkDelete('Delete Transaction');
  });

  it('既有交易可核對刪除對象，取消可回表單', () => {
    openDialog(<AddEditTradeModal open onClose={close} editing={{
      id: 't1', accountId: account.id, sym: 'ES', side: 'Long', entry: 100, exit: 102, qty: 1, pnl: 100,
      date: '2026-07-20', tags: [], holdingMinutes: 1,
    }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    checkDelete('Delete Trade');
  });

  it('平台及帳戶可試填但不能異動，標籤提供唯讀清單', () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    openDialog(<Settings />);
    expect(screen.queryByRole('button', { name: 'Delete platform Platform' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Trial/ }));
    const editor = screen.getByRole('dialog', { description: notice });
    fireEvent.change(within(editor).getByRole('textbox', { name: 'Account' }), { target: { value: 'Preview' } });
    expect(save().disabled).toBe(true);
    expect(within(editor).queryByRole('button', { name: 'Archive' })).toBeNull();
    expect(within(editor).queryByRole('button', { name: 'Delete' })).toBeNull();
    fireEvent.click(within(editor).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.getByText('Trial')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Rename platform Platform' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Platform name' }), { target: { value: 'Preview' } });
    expect(save().disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    fireEvent.click(screen.getByRole('button', { name: 'Strategies' }));
    expect(screen.getByText(notice)).toBeTruthy();
    expect(screen.getByText('opening range')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /pullback/ })).toBeNull();
  });

  it('勾選 CSV 交易仍會統計，全部有效也不送出', async () => {
    const onImport = vi.fn();
    const csv = 'Date,Symbol,Side,Entry,Exit,Qty,PnL,Charges\n2026-07-03,NQ,Long,100,101,1,15.72,4.28';
    openDialog(<PasteImportModal open csv={csv} defaultAccountId={account.id} accounts={[{ id: account.id, label: account.name }]}
      onClose={close} onImport={onImport} />);
    const confirm = await screen.findByRole('button', { name: 'Import 1 trade' });
    expect(await screen.findByText(/1 read · 1 valid/)).toBeTruthy();
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('dialog', { description: notice })).toBeTruthy();
    fireEvent.click(confirm);
    expect(onImport).not.toHaveBeenCalled();
  });
});

function checkDelete(name: string) {
  const confirm = within(screen.getByRole('dialog', { name }));
  expect(confirm.getByText(notice)).toBeTruthy();
  expect((confirm.getByRole('button', { name: 'Delete' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(confirm.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog', { name })).toBeNull();
  expect(close).not.toHaveBeenCalled();
}
