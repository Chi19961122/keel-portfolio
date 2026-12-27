// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import '@/i18n';
import { deferredView } from './deferredView';

function panel({ id }: { id: string }) {
  return <p>{id}</p>;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('只有實際開啟才下載，換頁再回來立即顯示，使用當前傳入的資料', async () => {
  const load = vi.fn(async () => panel);
  const Panel = deferredView('panel', load);
  const client = new QueryClient();
  const show = (id: string) => <QueryClientProvider client={client}>{id && <Panel id={id} />}</QueryClientProvider>;
  const mounted = render(show(''));
  expect(load).not.toHaveBeenCalled();
  mounted.rerender(show('first'));
  await screen.findByText('first');
  mounted.rerender(show(''));
  mounted.rerender(show('second'));
  expect(screen.getByText('second')).toBeTruthy();
  expect(load).toHaveBeenCalledTimes(1);
});

it('瀏覽器會記住模組下載失敗，提供重新整理且不重送相同的 import', async () => {
  const load = vi.fn(async () => panel).mockRejectedValueOnce(new Error('should not leak'));
  const Panel = deferredView('panel', load);
  render(<QueryClientProvider client={new QueryClient()}><Panel id="recovered" /></QueryClientProvider>);
  expect((await screen.findByRole('alert')).textContent).not.toContain('should not leak');
  expect(screen.getByRole('button', { name: 'Reload page' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  expect(load).toHaveBeenCalledTimes(1);
});

it('未快取頁面等復線再讀取，已載入畫面不因斷線卸載', async () => {
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const load = vi.fn(async () => panel);
  const Panel = deferredView('panel', load);
  render(<QueryClientProvider client={new QueryClient()}><Panel id="ready" /></QueryClientProvider>);
  expect(screen.getByRole('status').textContent).toMatch(/Offline.*reconnect/);
  expect(load).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  fireEvent(window, new Event('online'));
  await screen.findByText('ready');
  online.mockReturnValue(false);
  fireEvent(window, new Event('offline'));
  expect(screen.getByText('ready')).toBeTruthy();
  expect(load).toHaveBeenCalledTimes(1);
});

it('表單還在下載可按 Esc 離開並還原焦點，晚到的模組不會重開表單', async () => {
  let resolve!: (component: typeof panel) => void;
  const load = () => new Promise<typeof panel>((done) => { resolve = done; });
  function Content({ id }: { id: string; onClose: () => void }) {
    return <p>{id}</p>;
  }
  const Panel = deferredView('editor', async () => { await load(); return Content; }, (props) => props.onClose);
  function Host() {
    const [open, setOpen] = useState(false);
    return <>
      <button type="button" onClick={() => setOpen(true)}>Open</button>
      {open && <Panel id="late" onClose={() => setOpen(false)} />}
    </>;
  }
  render(<QueryClientProvider client={new QueryClient()}><Host /></QueryClientProvider>);
  const trigger = screen.getByText('Open');
  trigger.focus();
  fireEvent.click(trigger);
  await screen.findByRole('dialog');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(trigger);
  resolve(panel);
  await waitFor(() => expect(screen.queryByText('late')).toBeNull());
  fireEvent.click(trigger);
  await screen.findByText('late');
});

it('分頁預載與開啟使用同一個請求，等待時不建立元件，未變動的畫面不重繪', async () => {
  let resolve!: (component: typeof panel) => void;
  const load = vi.fn(() => new Promise<typeof panel>(done => { resolve = done; }));
  const renderPanel = vi.fn(panel);
  const Panel = deferredView('shared', load);
  const client = new QueryClient();
  const job = Panel.preload(client);
  expect(renderPanel).not.toHaveBeenCalled();
  const show = (id: string) => <QueryClientProvider client={client}><Panel id={id} /></QueryClientProvider>;
  const view = render(show('now'));
  resolve(renderPanel);
  await job;
  await screen.findByText('now');
  const count = renderPanel.mock.calls.length;
  view.rerender(show('now'));
  expect(renderPanel).toHaveBeenCalledTimes(count);
  view.rerender(show('new'));
  expect(screen.getByText('new')).toBeTruthy();
  expect(load).toHaveBeenCalledTimes(1);
});

it('不預載斷線或已失敗的畫面，清除工作階段後不會重用舊的快取', async () => {
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const load = vi.fn(async () => panel).mockRejectedValueOnce(new Error('offline'));
  const Panel = deferredView('shared', load);
  const client = new QueryClient();
  await Panel.preload(client);
  expect(load).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  await Panel.preload(client);
  await Panel.preload(client);
  expect(load).toHaveBeenCalledTimes(1);
  client.clear();
  await Panel.preload(client);
  expect(load).toHaveBeenCalledTimes(2);
  render(<QueryClientProvider client={client}><Panel id="restored" /></QueryClientProvider>);
  expect(screen.getByText('restored')).toBeTruthy();
});
