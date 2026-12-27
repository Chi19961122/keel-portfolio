import { useQuery, type QueryClient } from '@tanstack/react-query';
import type { Instrument } from '@/types/trade';
import { INSTRUMENTS } from '@/lib/instruments';
import { API_BASE_URL, PORTFOLIO } from '@/lib/apiConfig';
import { apiFetch } from '@/lib/apiClient';

/**
 * 取得商品規格清單。
 * - 若設定了 VITE_API_BASE_URL：呼叫後端 GET /api/instruments（全域共用，權威值）。
 * - 否則：使用 lib/instruments.ts 的靜態清單（僅供參考測試使用）。
 * 規格幾乎不變，長 staleTime 避免重複打 API。
 */
async function fetchInstrumentsFromApi(): Promise<Instrument[]> {
  const res = await apiFetch('/api/instruments');
  if (res.ok === false) {
    throw new Error(`取得商品規格失敗：${res.status}`);
  }
  return (await res.json()) as Instrument[];
}

async function fetchInstruments(): Promise<Instrument[]> {
  if (API_BASE_URL) {
    return fetchInstrumentsFromApi();
  }
  return INSTRUMENTS;
}

const instruments = {
  queryKey: ['instruments'],
  queryFn: fetchInstruments,
  staleTime: 30 * 60 * 1000,
};

export function useInstruments() {
  return useQuery({ ...instruments, enabled: !PORTFOLIO });
}

// 商品規格為全站共用。背景準備失敗不重試，使用者真正開單時按原有規則讀取。
export function prepareInstruments(client: QueryClient) {
  if (client.getQueryState(instruments.queryKey)?.status === 'error') return;
  return client.prefetchQuery({ ...instruments, retry: false });
}
