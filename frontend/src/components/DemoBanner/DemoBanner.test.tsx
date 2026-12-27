// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import '@/i18n';
import { todayISO } from '@/lib/today';
import { useUiStore } from '@/store/uiStore';
import { DemoBanner } from './DemoBanner';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useUiStore.setState({ dailySummaryDate: null, journalPageTrade: null });
});

describe('唯讀示範', () => {
  it('範例可用圖示前進、後退，焦點會移到目前的內容分類', async () => {
    render(<DemoBanner />);
    fireEvent.click(screen.getByRole('button', { name: 'See example' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getAllByRole('button').every((el) => el.textContent === '' && el.hasAttribute('aria-label'))).toBe(true);
    fireEvent.click(dialog.getByRole('button', { name: 'Next' }));
    const journal = dialog.getByRole('button', { name: 'Journal' });
    expect(journal.getAttribute('aria-current')).toBe('step');
    expect(document.activeElement).toBe(journal);
    fireEvent.click(dialog.getByRole('button', { name: 'Previous' }));
    expect(dialog.queryByRole('button', { name: 'Previous' })).toBeNull();
    expect(dialog.getAllByText(/Fees \$4.28/).length).toBeGreaterThan(0);
  });

  it('交易、筆記與兩種回顧不發請求也不換帳戶，關閉重開從頭開始', async () => {
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    const accounts = useUiStore.getState().activeAccountIds;
    render(<DemoBanner />);
    const open = screen.getByRole('button', { name: 'See example' });
    fireEvent.click(open);
    const root = await screen.findByRole('dialog');
    const example = within(root);
    expect(root.textContent).toContain('+$195.72');
    expect(root.textContent).toContain('Fees $4.28');
    fireEvent.click(example.getByRole('button', { name: 'Journal' }));
    expect(root.textContent).toContain('Early entry');
    fireEvent.click(example.getByRole('button', { name: 'Daily Summary' }));
    expect(root.textContent).toContain('+$111.44');
    fireEvent.click(example.getByRole('button', { name: 'Weekly Review' }));
    expect(root.textContent).toContain('12m');
    expect(root.textContent).toContain('-$84.28');
    expect(request).not.toHaveBeenCalled();
    expect(useUiStore.getState().activeAccountIds).toEqual(accounts);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(open);
    const current = await screen.findByRole('dialog');
    expect(current.textContent).toContain('Fees $4.28');
    fireEvent.click(within(current).getByRole('button', { name: 'Weekly Review' }));
    fireEvent.click(within(current).getByRole('button', { name: "Try today’s summary" }));
    expect(useUiStore.getState().dailySummaryDate).toBe(todayISO());
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
