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
  await visit('Journal', 'journal');
  const search = await screen.findByRole('searchbox', { name: 'Search journal' }, options);
  fireEvent.change(search, { target: { value: '回測' } });
  await waitFor(() => {
    expect(document.querySelector('main p mark')?.textContent).toBe('回測');
    expect(screen.getByRole('main').textContent).toContain('今天只練習等待回測');
  }, options);
  await visit('Trade Log', 'trades');
  const main = within(screen.getByRole('main'));
  const simulators = await main.findAllByRole('button', { name: 'Trade simulator' }, options);
  fireEvent.click(simulators[0]);
  const dialog = within(await screen.findByRole('dialog', { name: 'Trade simulator' }, options));
  expect(dialog.queryByRole('button', { name: /Save|Delete/ })).toBeNull();
  fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
  await visit('Calendar', 'calendar');
  await visit('Reports', 'reports');
  await visit('Settings', 'settings');
  expect(await main.findByText('Display preferences', {}, options)).toBeTruthy();
  expect(sessionStorage.getItem('keel.showcase.open')).toBe('yes');
  expect(Object.keys(sessionStorage).filter(k => /token|auth/i.test(k))).toEqual([]);
  expect(Object.keys(localStorage).filter(k => /token|auth/i.test(k))).toEqual([]);
  expect(document.querySelector('input[type=file]')).toBeNull();
  expect(network).not.toHaveBeenCalled();
});
