// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@/i18n';
import type { JournalSummary } from '@/lib/behavior';
import type { Trade } from '@/types/trade';
import { useUiStore } from '@/store/uiStore';
import { WeeklyReview } from './WeeklyReview';

const query = vi.hoisted(() => ({ data: undefined as JournalSummary[] | undefined, isFetching: false }));
vi.mock('@/features/journal/useAllJournals', () => ({ useAllJournals: () => query }));

const first: Trade = {
  id: 'one', date: '2026-10-13', accountId: 'a', sym: 'ES', side: 'Long', qty: 1,
  entry: 105, exit: 115, tags: [], holdingMinutes: 0, pnl: 10,
};
const next = { ...first, date: '2026-10-14', sym: 'MES', id: 'two' };
const view = () => <WeeklyReview trades={[next, first]} weekOffset={0} history={false} asOf="2026-10-18" onChange={vi.fn()} />;

afterEach(() => {
  cleanup();
  query.isFetching = false;
  query.data = undefined;
  useUiStore.getState().closeJournalModal();
});

it('第一次讀取不把空資料當作全部漏寫。存檔更新中保留同一個焦點，禁止誤開上一筆', () => {
  query.isFetching = true;
  const { rerender } = render(view());
  expect(screen.queryByRole('button', { name: /^Write next journal/ })).toBeNull();
  query.data = [];
  query.isFetching = false;
  rerender(view());
  const button = screen.getByRole('button', { name: /^Write next journal.*0 \/ 2.*2026-10-13/ });
  button.focus();

  query.isFetching = true;
  rerender(view());
  expect(document.activeElement).toBe(button);
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(button.getAttribute('aria-busy')).toBe('true');
  fireEvent.click(button);
  expect(useUiStore.getState().journalModal).toBeNull();

  query.isFetching = false;
  query.data = [{
    tradeId: 'one', accountId: 'a', symbol: 'ES', date: '2026-10-13',
    noteSnippet: 'A note', emotions: [], mistakes: [],
  }];
  rerender(view());
  const updated = screen.getByRole('button', { name: /^Write next journal.*1 \/ 2.*2026-10-14/ });
  expect(document.activeElement).toBe(updated);
  fireEvent.click(updated);
  expect(useUiStore.getState().journalModal).toMatchObject({ trade: { id: 'two' }, focus: 'notes' });
});
