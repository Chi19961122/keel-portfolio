import { expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';

// Load the real React entry point with the exported snapshot. Network access must never
// be required for login, searching, switching views or using the calculator.
it('runs the static edition from the sample records with no network or login token', async () => {
  const network = vi.fn(() => { throw new Error('Unexpected network request'); });
  vi.stubGlobal('fetch', network);
  vi.stubGlobal('XMLHttpRequest', network);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('scrollTo', () => {});
  HTMLElement.prototype.scrollIntoView = () => {};
  document.body.innerHTML = '<div id="root"></div>';
  const options = { timeout: 15000 };
  await act(async () => { await import('../src/main.tsx'); });
  expect(screen.getByText('demo@keel.example')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Open demo' }));
  const nav = within(await screen.findByRole('navigation', {}, options));
  expect(nav.getAllByRole('button')).toHaveLength(6);
  expect(await screen.findByRole('slider', {}, options)).toBeTruthy();

  const visit = async (name, path) => {
    fireEvent.click(nav.getByRole('button', { name }));
    await waitFor(() => expect(location.hash.split('?')[0]).toBe('#/' + path), options);
    await act(() => vi.dynamicImportSettled());
  };
  fireEvent.click(screen.getByRole('button', { name: 'How to read this journal' }));
  const guide = within(await screen.findByRole('dialog', { name: 'Two purchases, one average cost' }, options));
  fireEvent.click(guide.getByRole('button', { name: 'Holdings' }));
  expect(guide.getByText(/NT\$62\.51/)).toBeTruthy();
  expect(guide.getByText(/9\.58%/)).toBeTruthy();
  fireEvent.click(guide.getByRole('button', { name: 'Close' }));
  await visit('Journal', 'journal');
  const search = await screen.findByRole('searchbox', { name: 'Search journal' }, options);
  fireEvent.change(search, { target: { value: '定期定額' } });
  await waitFor(() => {
    expect(document.querySelector('main p mark')?.textContent).toBe('定期定額');
    expect(screen.getByRole('main').textContent).toContain('本週完成定期定額');
  }, options);
  await visit('Purchases', 'trades');
  const main = within(screen.getByRole('main'));
  const simulators = await main.findAllByRole('button', { name: 'Investment calculator' }, options);
  fireEvent.click(simulators[0]);
  const dialog = within(await screen.findByRole('dialog', { name: 'Investment calculator' }, options));
  expect(dialog.queryByRole('button', { name: /Save|Delete/ })).toBeNull();
  expect(dialog.getByText('145')).toBeTruthy();
  expect(dialog.getByText('NT$9,933.50')).toBeTruthy();
  expect(dialog.getByText('NT$66.50')).toBeTruthy();
  fireEvent.change(dialog.getByRole('textbox', { name: 'Budget' }), { target: { value: '686' } });
  expect(dialog.getByText('10')).toBeTruthy();
  expect(dialog.getByText('NT$0.00')).toBeTruthy();
  fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
  await visit('Calendar', 'calendar');
  await visit('Allocation', 'reports');
  const funds = within(await screen.findByRole('group', { name: 'Filter by ETF' }, options));
  expect(funds.getAllByRole('button')).toHaveLength(6);
  expect(screen.getByRole('group', { name: 'All ETFs' }).textContent).toContain('NT$219,465');
  const first = funds.getByRole('button', { name: /0050/ });
  fireEvent.click(first);
  expect(first.getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByRole('group', { name: '0050 · Yuanta Taiwan 50' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '6M' }));
  const bars = within(screen.getByRole('group', { name: 'Select contribution month' }));
  expect(bars.getAllByRole('button')).toHaveLength(6);
  const firstMonth = bars.getAllByRole('button')[0];
  fireEvent.click(firstMonth);
  expect(firstMonth.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'All ETFs' }));
  expect(first.getAttribute('aria-pressed')).toBe('false');

  const fundCount = () => within(screen.getByRole('group', { name: 'Filter by ETF' })).getAllByRole('button').length;
  fireEvent.click(screen.getByRole('button', { name: '2 portfolios selected' }));
  fireEvent.click(screen.getByRole('button', { name: 'Dividend Plan' }));
  await waitFor(() => expect(fundCount()).toBe(3), options);
  expect(screen.queryByText('00878')).toBeNull();
  expect(JSON.parse(sessionStorage.getItem('chi_accounts:v1:api:showcase'))).toEqual(['demo-atlas']);
  fireEvent.click(screen.getByRole('button', { name: 'Select all 2 portfolios' }));
  await waitFor(() => expect(fundCount()).toBe(6), options);
  fireEvent.click(screen.getByRole('button', { name: '2 portfolios selected' }));
  await visit('Settings', 'settings');
  expect(await main.findByText('Display preferences', {}, options)).toBeTruthy();
  fireEvent.click(main.getByRole('switch', { name: 'Show cents' }));
  expect(JSON.parse(sessionStorage.getItem('chi_dashboard:v1:api:showcase')).showCents).toBe(true);
  expect(sessionStorage.getItem('keel.showcase.open')).toBe('yes');
  expect(Object.keys(sessionStorage).filter(k => /token|auth/i.test(k))).toEqual([]);
  expect(Object.keys(localStorage).filter(k => /token|auth/i.test(k))).toEqual([]);
  expect(document.querySelector('input[type=file]')).toBeNull();
  expect(network).not.toHaveBeenCalled();
});
