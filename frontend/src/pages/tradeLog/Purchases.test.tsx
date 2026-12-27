// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import i18n from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import type { Trade } from '@/types/trade';
import { AddEditTradeModal } from './AddEditTradeModal';
import { calculateInvestment } from './investment';
import { TradeLog } from './TradeLog';

vi.mock('@/lib/apiConfig', () => ({ PORTFOLIO: true, API_BASE_URL: '' }));
vi.mock('@/features/trades/useTrades', () => ({ useTrades: () => ({ data: records }) }));

const purchases: Trade[] = [{
  id: 'a', accountId: 'demo', sym: '0050', qty: 2, entry: 65, exit: 68.5, charges: 1, pnl: 6,
  date: '2032-02-28', side: 'Long', tags: ['dca'], holdingMinutes: null,
}, {
  id: 'b', accountId: 'demo', sym: '00878', qty: 10, entry: 23, exit: 22.1, charges: 1, pnl: -10,
  date: '2032-01-30', side: 'Long', tags: ['reinvest'], holdingMinutes: null,
}];

let records = purchases;

afterEach(async () => {
  records = purchases;
  cleanup();
  vi.unstubAllGlobals();
  useUiStore.getState().closeTradeModal();
  useUiStore.getState().closeJournalModal();
  await i18n.changeLanguage('en');
});

describe('Investment estimates', () => {
  it('uses integer cents and charges a fee once, only for a purchase', () => {
    expect(calculateInvestment('1,001.10', '10.001').invalidPrice).toBe(true);
    expect(calculateInvestment('1,001.10', '10.00').estimate).toEqual({
      shares: 100, fee: 1, cost: 1001, remaining: 0.1,
    });
    expect(calculateInvestment('67.30', '22.10').estimate).toEqual({
      shares: 3, fee: 1, cost: 67.30, remaining: 0,
    });
    expect(calculateInvestment('23.09', '22.10').estimate).toEqual({
      shares: 0, fee: 0, cost: 0, remaining: 23.09,
    });
    for (const value of ['-1', '0', '1,,000', '1,2', '1e3', 'Infinity', '', '12345678901']) {
      expect(calculateInvestment(value, '1').invalidBudget).toBe(true);
      expect(calculateInvestment('1', value).estimate).toBeNull();
    }
  });

  it('updates price when changing ETFs and never offers a write action', () => {
    render(<AddEditTradeModal open editing={null} onClose={vi.fn()} />);
    const dialog = within(screen.getByRole('dialog'));
    const budget = dialog.getByRole('textbox', { name: 'Budget' });
    const price = dialog.getByRole('textbox', { name: 'Price per share' });
    expect(dialog.getByText('145')).toBeTruthy();
    expect(dialog.getByText('NT$9,933.50')).toBeTruthy();
    expect(dialog.getByText('NT$66.50')).toBeTruthy();
    fireEvent.change(budget, { target: { value: '101' } });
    fireEvent.change(price, { target: { value: '25' } });
    expect(dialog.getByText('4')).toBeTruthy();
    const selector = dialog.getByRole('combobox', { name: 'ETF' });
    fireEvent.click(selector);
    fireEvent.click(screen.getByRole('option', { name: /00878/ }));
    expect((price as HTMLInputElement).value).toBe('22.10');
    expect(dialog.getByText('NT$11.60')).toBeTruthy();
    fireEvent.change(price, { target: { value: '0' } });
    expect(price.getAttribute('aria-invalid')).toBe('true');
    expect(dialog.queryByText('NT$11.60')).toBeNull();
    expect(dialog.queryByRole('button', { name: /save|delete|submit/i })).toBeNull();
  });

  it('keeps the selected ETF when opening the calculator from purchase details', async () => {
    await i18n.changeLanguage('zh-Hant');
    render(<AddEditTradeModal open editing={purchases[1]} onClose={vi.fn()} />);
    const dialog = within(screen.getByRole('dialog', { name: '買進明細' }));
    expect(dialog.getByText('NT$231.00')).toBeTruthy();
    expect(dialog.getByText('NT$221.00')).toBeTruthy();
    expect(dialog.getByText('-NT$10.00')).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: i18n.t('portfolio.preview') }));
    expect(screen.getByRole('combobox', { name: 'ETF' }).textContent).toContain('00878');
    expect((screen.getByRole('textbox', { name: '示意買價' }) as HTMLInputElement).value).toBe('22.10');
  });
});

describe('Purchase list', () => {
  it('sorts by fee-inclusive return and filters by fund name, code and unrealized result', () => {
    render(<TradeLog saved={null} dismissSaved={vi.fn()} />);
    const rows = () => screen.getAllByRole('row').slice(1);
    expect(rows()).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Return' }));
    expect(rows()[0].textContent).toContain('00878');
    fireEvent.click(screen.getByRole('button', { name: 'Return' }));
    expect(rows()[0].textContent).toContain('0050');
    const search = screen.getByRole('searchbox', { name: 'Search purchases' });
    fireEvent.change(search, { target: { value: '國泰' } });
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain('00878');
    fireEvent.change(search, { target: { value: 'yuanta' } });
    expect(rows()[0].textContent).toContain('0050');
    fireEvent.click(screen.getByRole('combobox', { name: 'Filter by ETF' }));
    fireEvent.click(screen.getByRole('option', { name: /00878/ }));
    expect(rows()).toHaveLength(0);
    fireEvent.change(search, { target: { value: '' } });
    expect(rows()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Loss' }));
    fireEvent.click(screen.getByRole('button', { name: 'View purchase details' }));
    expect(useUiStore.getState().tradeModalEditing?.sym).toBe('00878');
  });

  it('keeps totals for every matched purchase and moves focus to the new page', () => {
    records = Array.from({ length: 21 }, (_, id) => ({ ...purchases[0], id: String(id) }));
    render(<TradeLog saved={null} dismissSaved={vi.fn()} />);
    const region = screen.getByRole('region', { name: /1–20/ });
    region.scrollIntoView = vi.fn();
    expect(within(region).getAllByRole('row')).toHaveLength(21);
    fireEvent.click(screen.getByRole('button', { name: i18n.t('tradelog.nextPage') }));
    expect(within(region).getAllByRole('row')).toHaveLength(2);
    expect(document.activeElement).toBe(region);
    expect(screen.getByText(/Cost incl. fees NT\$2,751.00/)).toBeTruthy();
    expect(screen.getByText((_, node) => node?.tagName === 'STRONG' && node.textContent === 'NT$126.00')).toBeTruthy();
  });

  it.each(['zh-Hant', 'en'])('uses investment terms on mobile, including filter and sort labels (%s)', async lang => {
    await i18n.changeLanguage(lang);
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    render(<TradeLog saved={null} dismissSaved={vi.fn()} />);
    expect(screen.getByText(lang === 'en' ? '2 shares × NT$65.00' : '2 股 × NT$65.00')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: i18n.t('tradelog.filters') }));
    const sort = screen.getByRole('combobox', { name: i18n.t('tradelog.sortBy') });
    fireEvent.click(sort);
    expect(screen.getByRole('option', { name: lang === 'en' ? /Return ↑/ : /報酬率 ↑/ })).toBeTruthy();
    const labels = Array.from(document.querySelectorAll('[aria-label],[aria-description]'),
      node => [node.getAttribute('aria-label'), node.getAttribute('aria-description')].join(' '));
    expect([document.body.textContent, ...labels].join(' ')).not.toMatch(
      /交易|多空|做空|做多|口數|點數|停損|進場|出場|勝率|\b(long|short|trades?|contracts?|ticks?|stop.loss|R multiple|win rate)\b/i,
    );
    fireEvent.click(sort);
    fireEvent.click(screen.getAllByRole('button', { name: i18n.t('tradelog.openJournal') })[1]);
    expect(useUiStore.getState().journalModal).toEqual({ trade: purchases[1], focus: 'notes' });
  });
});
