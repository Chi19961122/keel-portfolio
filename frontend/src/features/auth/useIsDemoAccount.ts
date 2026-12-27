import { useAuthStore } from '@/store/authStore';
import { API_BASE_URL, PORTFOLIO } from '@/lib/apiConfig';
import { getStoredToken } from '@/lib/apiClient';
import { isDemoToken } from '@/lib/jwtClaims';

/**
 * 目前登入的是不是「示範帳號（唯讀展示）」。供 App 殼層決定要不要顯示唯讀提示。
 *
 * 判斷來源是權杖的 `demo` claim（見 lib/jwtClaims），不是 email 或名稱——
 * 與後端 `DemoAccountWriteFilter` 看的是同一個值，所以「前端說唯讀」與「後端真的擋」不會各說各話。
 *
 * 公開版登入時已檢查權杖，此處仍固定唯讀，避免瀏覽器無法保存使用者資訊時顯示儲存入口。
 * mock 模式（沒有 API_BASE_URL）沒有權杖、寫入也都成功，一律不是。
 *
 * 訂閱 `user` 是為了在工作階段變動時重新計算：登入、登出、換發都會換掉 store 裡的 user 物件，
 * 而權杖本身放在 storage 裡、不是 React 狀態，沒有東西可以直接訂閱。
 */
export function useIsDemoAccount(): boolean {
  const user = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  if (PORTFOLIO) return isAuthenticated;
  if (!API_BASE_URL || !isAuthenticated || user === null) return false;
  return isDemoToken(getStoredToken());
}
