// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/i18n';
import { ApiStatusError } from '@/lib/apiError';
import { PasteImportModal } from './PasteImportModal';

afterEach(cleanup);
const accounts = [{ id: 'a', label: 'First' }, { id: 'b', label: 'Second' }];
const header = 'Date,Symbol,Side,Entry,Exit,Qty,AccountId,PnL,Charges,TradeNotes';
const row = '2026-01-03,MNQ,short,21100,21090,1,a,16,4,one';
const batch = [header, row, row, row.replace('short', 'SELL'), row.replace(',a,', ',b,')].join('\n');

function preview(csv: string | undefined, onImport = vi.fn().mockResolvedValue(undefined)) {
  const onClose = vi.fn();
  const query = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={query}>
      <PasteImportModal open csv={csv} defaultAccountId="a" accounts={accounts} onImport={onImport} onClose={onClose} />
    </QueryClientProvider>,
  );
  return { onImport, onClose };
}

describe('匯入預覽', () => {
  it('檔案不會自動寫入，保留各來源對應，錯誤和重複預設略過', async () => {
    const { onImport, onClose } = preview(batch);
    expect(await screen.findByText(/4 read · 3 valid · 2 skipped · 1 possible duplicate/)).toBeTruthy();
    expect(screen.getByText(/Line 4 .*Long.*Short/)).toBeTruthy();
    expect(onImport).not.toHaveBeenCalled();
    const confirm = screen.getByRole('button', { name: 'Import 2 trades' });
    await waitFor(() => expect(confirm.hasAttribute('disabled')).toBe(false));
    fireEvent.click(confirm);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onImport.mock.calls[0][0]).toMatchObject([
      { destinationAccountId: 'a', side: 'Short', pnl: 16, charges: 4, notes: 'one' },
      { destinationAccountId: 'b', side: 'Short', pnl: 16, charges: 4, notes: 'one' },
    ]);
  });

  it('多個未知來源須明確指定各自目的帳戶才開放送出', async () => {
    const { onImport } = preview(undefined);
    const broker = 'ABC\nSource-1\n6E\n2026/7/3 13:33:47\n2026/7/3 13:41:21\nshort\n1\n1.10005\n1.10000\n6.25\n0';
    fireEvent.change(screen.getByRole('textbox'), { target: { value: broker + '\nDetails\n' + broker.replace('Source-1', 'Source-2') } });
    expect(screen.getByText('ABC · Source-1')).toBeTruthy();
    expect(screen.getByText('ABC · Source-2')).toBeTruthy();
    const confirm = screen.getByRole('button', { name: 'Import 2 trades' });
    expect(confirm.hasAttribute('disabled')).toBe(true);
    for (const label of ['First', 'Second']) {
      fireEvent.click(screen.getAllByText('Select account')[0]);
      fireEvent.click(within(screen.getByRole('listbox')).getByText(label));
    }
    await waitFor(() => expect(confirm.hasAttribute('disabled')).toBe(false));
    fireEvent.click(confirm);
    expect(onImport.mock.calls[0][0]).toMatchObject([{ destinationAccountId: 'a' }, { destinationAccountId: 'b' }]);
  });

  it('示範帳戶錯誤保留預覽，重試成功前不關閉或重複匯入', async () => {
    let resolve!: () => void;
    const pending = new Promise<void>((done) => { resolve = done; });
    const request = vi.fn().mockRejectedValueOnce(new ApiStatusError(403, 'Forbidden')).mockReturnValueOnce(pending);
    const { onClose } = preview([header, row].join('\n'), request);
    const confirm = await screen.findByRole('button', { name: 'Import 1 trade' });
    await waitFor(() => expect(confirm.hasAttribute('disabled')).toBe(false));
    fireEvent.click(confirm);
    expect(await screen.findByText(/read-only demo|demo account is read-only/i)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[0][1]).toMatch(/^[\da-f-]{36}$/);
    expect(request.mock.calls[1][1]).toBe(request.mock.calls[0][1]);
    expect(onClose).not.toHaveBeenCalled();
    resolve();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});
