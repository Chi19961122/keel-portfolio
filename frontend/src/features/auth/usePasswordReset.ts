import { useMutation } from '@tanstack/react-query';
import { ApiStatusError } from '@/lib/apiError';
import { apiFetch } from '@/lib/apiClient';

/**
 * 匿名：提出忘記密碼申請（無寄信版）。
 * 已註冊和未註冊信箱皆回 202，不傳回帳戶存在與否。限流和服務錯誤時不宣稱已受理。
 */
export function useForgotPassword() {
  return useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (email: string): Promise<void> => {
      const res = await apiFetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      if (res.status !== 202) throw new ApiStatusError(res.status, '無法送出重設申請');
    },
  });
}

/**
 * 匿名：以重設 token 設定新密碼。
 * 回傳 true 表示成功（後端 204）；任何失敗（連結無效／過期／已用／密碼太弱）後端一律回同一則泛化 400，
 * 此處只回 false，由呼叫端顯示泛化錯誤，不區分原因。
 */
export function useResetPassword() {
  return useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (vars: { token: string; newPassword: string }): Promise<boolean> => {
      const res = await apiFetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(vars),
      });
      if (res.status === 400) return false;
      if (res.status !== 204) throw new ApiStatusError(res.status, '重設密碼服務暫時無法使用');
      return true;
    },
  });
}
