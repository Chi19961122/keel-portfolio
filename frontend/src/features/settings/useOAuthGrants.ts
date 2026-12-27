import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { API_BASE_URL } from '@/lib/apiConfig';
import { apiFetch } from '@/lib/apiClient';
import { throwIfNotOk } from '@/lib/apiError';

/** 以 OAuth 連上 Keel 的 AI 應用程式（例如在 claude.ai 加的連接器）。 */
export interface OAuthGrant {
  id: number;
  clientName: string;
  clientHost: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
}

const KEY = ['oauth-grants'] as const;

/** 列出已連線的應用程式（只在 API 模式）。 */
export function useOAuthGrants(enabled: boolean) {
  return useQuery({
    queryKey: KEY,
    enabled: enabled && !!API_BASE_URL,
    queryFn: async ({ signal }): Promise<OAuthGrant[]> => {
      const res = await apiFetch('/api/settings/oauth-grants', { signal });
      await throwIfNotOk(res, '取得已連線的應用程式失敗');
      return (await res.json()) as OAuthGrant[];
    },
  });
}

/** 中斷連線；該應用程式的通行證立即失效，要用時得重新連線。 */
export function useRevokeOAuthGrant() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: number): Promise<void> => {
      const res = await apiFetch(`/api/settings/oauth-grants/${id}`, { method: 'DELETE' });
      // 已經中斷（例如另一個分頁）視同完成。
      if (res.status === 404) return;
      await throwIfNotOk(res, '中斷連線失敗');
    },
    onSettled: () => client.invalidateQueries({ queryKey: KEY }),
  });
}
