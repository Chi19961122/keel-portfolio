import { useSyncExternalStore } from 'react';
import { onlineManager, useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { API_BASE_URL } from '@/lib/apiConfig';
import { apiFetch, apiSession } from '@/lib/apiClient';
import { ApiStatusError } from '@/lib/apiError';
import { useAuthStore, type AuthUser } from '@/store/authStore';

export interface AdminUser {
  id: number;
  name: string;
  email: string;
  isAdmin: boolean;
}

export interface CreateUserResult {
  user: AdminUser;
  temporaryPassword: string;
}

/** 待處理的密碼重設申請（使用者按了「忘記密碼」，尚未由 admin 產生連結）。 */
export interface ResetRequest {
  userId: number;
  email: string;
  displayName: string;
  requestedAt: string;
}

/** 取得所有使用者（僅管理員；enabled 由呼叫端控制）。 */
export function useUsers(enabled: boolean) {
  return useQuery({
    queryKey: ['users'],
    enabled: enabled && !!API_BASE_URL,
    gcTime: 0,
    queryFn: async ({ signal }): Promise<AdminUser[]> => {
      const res = await apiFetch('/api/users', { signal });
      if (res.ok === false) throw new Error(`取得使用者失敗：${res.status}`);
      return (await res.json()) as AdminUser[];
    },
  });
}

/** 取得待處理的密碼重設申請（僅管理員；enabled 由呼叫端控制）。 */
export function useResetRequests(enabled: boolean) {
  return useQuery({
    queryKey: ['reset-requests'],
    enabled: enabled && !!API_BASE_URL,
    gcTime: 0,
    queryFn: async ({ signal }): Promise<ResetRequest[]> => {
      const res = await apiFetch('/api/users/reset-requests', { signal });
      if (res.ok === false) throw new Error(`取得重設申請失敗：${res.status}`);
      return (await res.json()) as ResetRequest[];
    },
  });
}

/** 管理員：建立使用者、重設密碼。 */
export function useUserMutations() {
  const queryClient = useQueryClient();
  const invalidateUsers = () => { void queryClient.invalidateQueries({ queryKey: ['users'] }); };
  const invalidateRequests = () => { void queryClient.invalidateQueries({ queryKey: ['reset-requests'] }); };
  const invalidateBoth = () => { invalidateUsers(); invalidateRequests(); };

  const createUser = useMutation({
    ...immediateWrite,
    mutationFn: async (vars: { email: string; name: string }): Promise<CreateUserResult> => {
      const res = await apiFetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(vars),
      });
      if (res.status === 409) throw new ApiStatusError(409, 'conflict');
      if (res.status !== 201) throw new ApiStatusError(res.status, '建立使用者失敗');
      const result = (await res.json()) as CreateUserResult;
      if (!result?.user?.email || !hasText(result.temporaryPassword)) throw new Error('回應缺少帳號或密碼');
      return result;
    },
    onSuccess: invalidateUsers,
  });

  const resetPassword = useMutation({
    ...immediateWrite,
    mutationFn: async (id: number): Promise<string> => {
      const res = await apiFetch(`/api/users/${id}/reset-password`, { method: 'POST' });
      if (res.status !== 200) throw new ApiStatusError(res.status, '重設密碼失敗');
      const data = (await res.json()) as { temporaryPassword: string };
      if (!hasText(data?.temporaryPassword)) throw new Error('回應缺少密碼');
      return data.temporaryPassword;
    },
  });

  // admin：為使用者產生忘記密碼重設連結（回傳明文 token 僅此一次）；產生後使待處理申請清單失效重取。
  const generateResetLink = useMutation({
    ...immediateWrite,
    mutationFn: async (id: number): Promise<{ token: string; expiresAt: string }> => {
      const res = await apiFetch(`/api/users/${id}/reset-link`, { method: 'POST' });
      if (res.status !== 200) throw new ApiStatusError(res.status, '產生重設連結失敗');
      const data = (await res.json()) as { token: string; expiresAt: string };
      if (!hasText(data?.token) || !Number.isFinite(Date.parse(data.expiresAt))) throw new Error('重設連結資料不完整');
      return data;
    },
    onSuccess: invalidateRequests,
  });

  const updateUser = useMutation({
    ...immediateWrite,
    mutationFn: async (vars: { id: number; name: string; email: string; isAdmin: boolean }): Promise<void> => {
      const res = await apiFetch(`/api/users/${vars.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: vars.name, email: vars.email, isAdmin: vars.isAdmin }),
      });
      if (res.status === 409) throw new ApiStatusError(409, await conflictKind(res));
      if (res.status !== 204) throw new ApiStatusError(res.status, '更新使用者失敗');
    },
    onSuccess: invalidateBoth,
  });

  const deleteUser = useMutation({
    ...immediateWrite,
    mutationFn: async (id: number): Promise<void> => {
      const res = await apiFetch(`/api/users/${id}`, { method: 'DELETE' });
      if (res.status === 409) throw new ApiStatusError(409, await conflictKind(res));
      if (res.status !== 204) throw new ApiStatusError(res.status, '刪除使用者失敗');
    },
    onSuccess: invalidateBoth,
  });

  return { createUser, resetPassword, generateResetLink, updateUser, deleteUser };
}

function hasText(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

/** 由 409 回應辨識衝突種類：'lastAdmin'（需保留管理員）或 'conflict'（email 重複）。 */
async function conflictKind(res: Response): Promise<'lastAdmin' | 'conflict'> {
  const problem = (await res.json().catch(() => null)) as { title?: string } | null;
  return problem?.title?.includes('管理員') ? 'lastAdmin' : 'conflict';
}

/** 帳號操作絕不排到復線後重送。回報結果後不保留含密碼的 mutation。 */
const immediateWrite = {
  networkMode: 'always',
  retry: false,
  gcTime: 0,
  onMutate: () => {
    if (API_BASE_URL && !onlineManager.isOnline()) throw new ApiStatusError(0, '目前離線');
  },
} as const;

const personalWrite = { ...immediateWrite, mutationKey: ['account-profile'] } as const;

/** 個人資料和改密碼都會換發登入憑證，避免兩份表單同時送出。 */
export function useAccountWriteState() {
  const offline = useAccountOffline();
  const busy = useIsMutating({ mutationKey: personalWrite.mutationKey }) > 0;
  return { busy, offline };
}

export function useAccountOffline() {
  const online = useSyncExternalStore(onlineManager.subscribe, () => onlineManager.isOnline());
  return !!API_BASE_URL && !online;
}

export function useUpdateProfile() {
  return useMutation({
    ...personalWrite,
    mutationFn: ({ name, email }: { name: string; email: string }) =>
      useAuthStore.getState().updateProfile(name, email),
  });
}

/** 只有後端明確回報目前密碼錯誤時，才提示使用者檢查該欄。 */
export function useChangePassword() {
  return useMutation({
    ...personalWrite,
    mutationFn: async (vars: { currentPassword: string; newPassword: string }) => {
      const started = apiSession();
      const res = await apiFetch('/api/auth/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(vars),
      });
      if (res.status === 400) {
        const problem = await res.json().catch(() => null);
        if (problem?.title === '目前密碼錯誤') return 'incorrect';
      }
      if (!res.ok) throw new ApiStatusError(res.status, '無法確認密碼變更');
      const data = (await res.json()) as { token: string; user: AuthUser };
      return useAuthStore.getState().applySession(data.token, data.user, started) ? 'ok' : 'stale';
    },
  });
}
