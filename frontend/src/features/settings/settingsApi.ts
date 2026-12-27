import type { Account, Platform } from '@/types/trade';
import { apiFetch } from '@/lib/apiClient';
import { ApiConflictError, parseConflictDetail, throwIfNotOk } from '@/lib/apiError';

export interface SettingsData {
  platforms: Platform[];
  tags: string[];
}

async function send(path: string, init?: RequestInit): Promise<Response> {
  const res = await apiFetch(path, init);
  await throwIfNotOk(res, '設定 API 失敗');
  return res;
}

const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export async function apiGetSettings(signal?: AbortSignal): Promise<SettingsData> {
  const res = await send('/api/settings', { signal });
  return (await res.json()) as SettingsData;
}

export async function apiCreatePlatform(name: string): Promise<Platform> {
  const res = await send('/api/settings/platforms', jsonInit('POST', { name }));
  return (await res.json()) as Platform;
}

/**
 * 刪除平台。底下帳戶仍有資金或交易紀錄時後端回 409——**不能走共用的 `send()`**，
 * 那個 helper 對任何非 2xx 一律丟同一種泛用 Error，呼叫端就沒辦法分辨「這是被拒絕」
 * 還是「純網路/伺服器錯誤」，也就沒辦法決定要不要顯示後端給的 detail、要不要回滾
 * 樂觀更新（#16 前端配套：removePlatform 原本這裡完全沒有分支，409 被 console.error
 * 吞掉，畫面卻已經先把平台從清單移除）。
 */
export async function apiDeletePlatform(id: string, conflictFallback: string): Promise<void> {
  const res = await apiFetch(`/api/settings/platforms/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (res.status === 409) {
    throw new ApiConflictError(await parseConflictDetail(res, conflictFallback));
  }
  await throwIfNotOk(res, '設定 API 失敗');
}

export async function apiRenamePlatform(id: string, name: string): Promise<void> {
  await send(`/api/settings/platforms/${encodeURIComponent(id)}`, jsonInit('PUT', { name }));
}

/** PUT /api/settings/accounts/{id} 的 prop firm 欄位（name 必填；其餘省略代表不變）。 */
export type AccountDetails = Pick<Account, 'name' | 'planSize' | 'stage' | 'status' | 'openedOn'>;

export interface UpdateAccountPayload extends AccountDetails {
  clearPlanSize?: boolean;
  clearOpenedOn?: boolean;
  /** true 封存、false 取消封存；省略＝不變。 */
  archived?: boolean;
}

export async function apiUpdateAccount(id: string, payload: UpdateAccountPayload): Promise<Account> {
  const res = await send(`/api/settings/accounts/${encodeURIComponent(id)}`, jsonInit('PUT', payload));
  return (await res.json()) as Account;
}

export async function apiCreateAccount(platformId: string, details: AccountDetails): Promise<Account> {
  const res = await send(
    `/api/settings/platforms/${encodeURIComponent(platformId)}/accounts`,
    jsonInit('POST', details),
  );
  return (await res.json()) as Account;
}

/** 刪除帳戶。該帳戶仍有資金或交易紀錄時後端回 409——理由同 {@link apiDeletePlatform}。 */
export async function apiDeleteAccount(id: string, conflictFallback: string): Promise<void> {
  const res = await apiFetch(`/api/settings/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (res.status === 409) {
    throw new ApiConflictError(await parseConflictDetail(res, conflictFallback));
  }
  await throwIfNotOk(res, '設定 API 失敗');
}

export async function apiAddTag(tag: string): Promise<void> {
  await send('/api/settings/tags', jsonInit('POST', { tag }));
}

export async function apiRemoveTag(tag: string): Promise<void> {
  await send(`/api/settings/tags?name=${encodeURIComponent(tag)}`, { method: 'DELETE' });
}
