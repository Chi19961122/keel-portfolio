// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { apiFetch } from '@/lib/apiClient';
import { prepareInstruments, useInstruments } from './useInstruments';

vi.mock('@/lib/apiConfig', () => ({ PORTFOLIO: false, API_BASE_URL: 'http://api.test' }));
vi.mock('@/lib/apiClient', () => ({ apiFetch: vi.fn() }));
const get = vi.mocked(apiFetch);
afterEach(() => {
  cleanup();
  get.mockReset();
});

function openForm(client: QueryClient) {
  return renderHook(useInstruments, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  }).result;
}

it('閒置預備和開單共用規格請求，換工作階段後重新取得', async () => {
  const client = new QueryClient();
  const specs = [{ symbol: 'MNQ', pointValue: 2 }];
  get.mockImplementation(async () => Response.json(specs));
  await Promise.all([prepareInstruments(client), prepareInstruments(client)]);
  const form = openForm(client);
  expect(form.current.data).toEqual(specs);
  expect(get).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledWith('/api/instruments');
  cleanup();
  client.clear();
  await prepareInstruments(client);
  expect(get).toHaveBeenCalledTimes(2);
  client.clear();
});

it('預備規格失敗不在背景反覆重試，真正開單仍能正常取得', async () => {
  const client = new QueryClient();
  get.mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json([{ symbol: 'MES' }]));
  await prepareInstruments(client);
  await prepareInstruments(client);
  expect(get).toHaveBeenCalledTimes(1);
  const form = openForm(client);
  await waitFor(() => expect(form.current.data).toEqual([{ symbol: 'MES' }]));
  expect(get).toHaveBeenCalledTimes(2);
  cleanup();
  client.clear();
});
