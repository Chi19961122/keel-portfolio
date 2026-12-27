// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/i18n';
import { JournalFeedPage } from './JournalFeedPage';

const rereadNotes = vi.fn();
const rereadDaily = vi.fn();
let missing = true;
let entries = [{ entryDate: '2022-04-05', mood: null, noteSnippet: 'My review' }];
vi.mock('@/features/trades/useTrades', () => ({ useTrades: () => ({ data: [] }) }));
vi.mock('@/features/journal/useAllJournals', () => ({
  useAllJournals: () => ({ data: [], refetch: rereadNotes }),
}));
vi.mock('@/features/journal/useDailySummaries', () => ({
  useDailySummaries: () => ({
    isError: missing,
    refetch: rereadDaily,
    data: missing ? undefined : entries,
  }),
}));

vi.mock('@/features/journal/useDailySummary', () => ({
  useDailySummary: (date: string) => {
    const item = entries.find((row) => row.entryDate === date);
    return { isFetched: true, data: item && { ...item, notes: item.noteSnippet } };
  },
}));

afterEach(() => {
  cleanup();
  missing = true;
  entries = [{ entryDate: '2022-04-05', mood: null, noteSnippet: 'My review' }];
});

describe('筆記清單', () => {
  it('月曆選較早日期直接翻至該頁，搜尋從完整集合找，清空回到第一頁', () => {
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = vi.fn();
    try {
      missing = false;
      entries = Array.from({ length: 30 }, (_, i) => ({
        entryDate: '2022-04-' + String(i + 1).padStart(2, '0'), mood: null, noteSnippet: 'Review #' + (i + 1),
      }));
      render(<QueryClientProvider client={new QueryClient()}><JournalFeedPage /></QueryClientProvider>);
      expect(screen.getAllByText('1–25 / 30').length).toBeGreaterThan(0);
      expect(screen.queryByText('Review #1')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: /2022-04-01/ }));
      expect(screen.getAllByText('26–30 / 30').length).toBeGreaterThan(0);
      expect(screen.getByText('Review #1')).toBeTruthy();
      expect(screen.queryByText('Review #29')).toBeNull();
      const search = screen.getByRole('searchbox');
      fireEvent.change(search, { target: { value: '#29' } });
      expect(screen.getByText('#29').tagName).toBe('MARK');
      expect(screen.queryByText('26–30 / 30')).toBeNull();
      fireEvent.change(search, { target: { value: '' } });
      expect(screen.getAllByText('1–25 / 30').length).toBeGreaterThan(0);
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });

  it('較早的空白日期新增後移到第二頁時，游標所在的編輯區不中斷', () => {
    missing = false;
    entries = Array.from({ length: 27 }, (_, i) => ({
      entryDate: '2022-04-' + String(i + 3).padStart(2, '0'), mood: null, noteSnippet: 'Older #' + (i + 3),
    }));
    const client = new QueryClient();
    const view = () => <QueryClientProvider client={client}><JournalFeedPage /></QueryClientProvider>;
    const page = render(view());
    fireEvent.click(screen.getByRole('button', { name: '2022-04-02' }));
    const editor = screen.getByRole('textbox', { name: 'Daily notes' });
    editor.focus();
    editor.textContent = 'New note';
    entries = [...entries, { entryDate: '2022-04-02', mood: null, noteSnippet: 'New note' }];
    page.rerender(view());
    expect(screen.getAllByText('26–28 / 28').length).toBeGreaterThan(0);
    expect(screen.getByRole('textbox', { name: 'Daily notes' })).toBe(editor);
    expect(document.activeElement).toBe(editor);
    expect(editor.textContent).toBe('New note');
  });

  it('總結讀取失敗可單獨重試，篩選無結果可回到原筆記', () => {
    const client = new QueryClient();
    const view = () => <QueryClientProvider client={client}><JournalFeedPage /></QueryClientProvider>;
    const page = render(view());
    expect(screen.getByRole('alert').textContent).toContain('Daily summaries');
    expect(screen.queryByText('No journal entries yet')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(rereadNotes).not.toHaveBeenCalled();
    expect(rereadDaily).toHaveBeenCalledOnce();
    missing = false;
    page.rerender(view());
    expect(screen.getByText('My review')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(screen.getByText('No entries match these filters')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByText('My review')).toBeTruthy();
  });
});
