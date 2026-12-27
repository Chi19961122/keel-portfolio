import { useMutation, useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/apiClient';
import { ApiStatusError, throwIfNotOk } from '@/lib/apiError';
import { oauthRequestQuery, type OAuthRequest } from '@/lib/oauthRequest';

/** 後端對授權請求的檢查結果。 */
export interface OAuthPreview {
  isValid: boolean;
  error: string | null;
  errorDescription: string | null;
  /** 可以把錯誤帶回 Claude 時的網址；null 表示只能顯示在頁面上。 */
  errorRedirectUrl: string | null;
  clientName: string;
  clientHost: string;
  redirectHost: string;
  isLoopbackRedirect: boolean;
  scopes: string[];
}

/** 允許／拒絕的結果：要導向的網址，或請求已失效時的檢查結果。 */
export type OAuthDecision =
  | { kind: 'redirect'; url: string }
  | { kind: 'invalid'; preview: OAuthPreview }
  | { kind: 'demo' };

/** 檢查授權請求（登入後才呼叫）。不重試：請求無效時重試也不會變有效。 */
export function useOAuthPreview(request: OAuthRequest) {
  return useQuery({
    queryKey: ['oauth-preview', oauthRequestQuery(request)],
    retry: false,
    staleTime: Infinity,
    queryFn: async ({ signal }): Promise<OAuthPreview> => {
      const res = await apiFetch(`/api/oauth/authorize?${oauthRequestQuery(request)}`, { signal });
      await throwIfNotOk(res, '檢查連線請求失敗');
      return (await res.json()) as OAuthPreview;
    },
  });
}

/** 使用者按「允許」或「拒絕」。 */
export function useOAuthDecision(request: OAuthRequest) {
  return useMutation({
    mutationFn: async (decision: 'approve' | 'deny'): Promise<OAuthDecision> => {
      const res = await apiFetch(`/api/oauth/authorize/${decision}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      if (res.status === 403) return { kind: 'demo' };
      if (res.status === 400) {
        const body = (await res.json().catch(() => null)) as OAuthPreview | null;
        if (body && typeof body.isValid === 'boolean') return { kind: 'invalid', preview: body };
        throw new ApiStatusError(400, '連線請求無效');
      }
      await throwIfNotOk(res, '送出決定失敗');
      const body = (await res.json()) as { redirectUrl: string };
      return { kind: 'redirect', url: body.redirectUrl };
    },
  });
}
