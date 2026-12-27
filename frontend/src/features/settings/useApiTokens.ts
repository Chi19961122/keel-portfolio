import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { API_BASE_URL } from '@/lib/apiConfig';
import { apiFetch } from '@/lib/apiClient';
import { ApiConflictError, parseConflictDetail, throwIfNotOk } from '@/lib/apiError';

/** 個人存取金鑰（不含明文）。 */
export interface ApiToken {
  id: number;
  name: string;
  tokenPrefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

/** 剛建立的金鑰：`token` 是唯一一次拿得到的明文，只能放在當下的對話框裡。 */
export interface CreatedApiToken extends ApiToken {
  token: string;
}

const KEY = ['api-tokens'] as const;

/** 列出目前有效的金鑰（只在 API 模式）。 */
export function useApiTokens(enabled: boolean) {
  return useQuery({
    queryKey: KEY,
    enabled: enabled && !!API_BASE_URL,
    queryFn: async ({ signal }): Promise<ApiToken[]> => {
      const res = await apiFetch('/api/settings/api-tokens', { signal });
      await throwIfNotOk(res, '取得金鑰失敗');
      return (await res.json()) as ApiToken[];
    },
  });
}

/** 建立金鑰；數量達上限時丟出 {@link ApiConflictError}，訊息取自後端。 */
export function useCreateApiToken(limitFallback: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (name: string): Promise<CreatedApiToken> => {
      const res = await apiFetch('/api/settings/api-tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (res.status === 409) throw new ApiConflictError(await parseConflictDetail(res, limitFallback));
      await throwIfNotOk(res, '建立金鑰失敗');
      return (await res.json()) as CreatedApiToken;
    },
    // 明文不進快取：只重新抓清單，清單本來就不含明文。
    onSuccess: () => client.invalidateQueries({ queryKey: KEY }),
  });
}

/** 撤銷金鑰；撤銷後立即失效。 */
export function useRevokeApiToken() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: number): Promise<void> => {
      const res = await apiFetch(`/api/settings/api-tokens/${id}`, { method: 'DELETE' });
      // 已經被撤銷（例如另一個分頁）視同完成。
      if (res.status === 404) return;
      await throwIfNotOk(res, '撤銷金鑰失敗');
    },
    onSettled: () => client.invalidateQueries({ queryKey: KEY }),
  });
}
