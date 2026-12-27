import { API_BASE_URL } from '@/lib/apiConfig';
import { apiSession } from '@/lib/apiClient';
import { browserStorage } from '@/lib/browserSession';
import { readJwtPayload } from '@/lib/jwtClaims';
import { parseSelection } from '@/lib/accountScope';
import { parseDashboard, type DashboardPreferences } from '@/lib/dashboardPreferences';

/** 真實使用者按權杖 sub 分隔，不把 email、平台名稱或帳戶代碼放進網址。 */
export function accountPreferences() {
  try {
    const session = apiSession();
    // The public static edition has no tokens or identities. Only keep display choices in this tab.
    const offline = import.meta.env.VITE_STATIC_DEMO === 'true';
    const owner = offline ? 'showcase' : API_BASE_URL ? readJwtPayload(session?.token ?? null)?.sub : 'mock';
    if (typeof owner !== 'string' || !owner) return null;
    const scope = API_BASE_URL ? `api:${owner}` : 'mock';
    const key = `chi_accounts:v1:${scope}`;
    const dashboardKey = `chi_dashboard:v1:${scope}`;
    const storage = browserStorage(offline ? 'session' : API_BASE_URL ? session?.storage ?? 'memory' : 'local');
    if (!storage) return null;
    const write = (name: string, value: unknown) => {
      try {
        if (value == null) storage.removeItem(name);
        else storage.setItem(name, JSON.stringify(value));
      } catch {
        // 配額或隱私設定阻擋偏好寫入，保留當前操作。
      }
    };
    return {
      ids: parseSelection(storage.getItem(key)),
      dashboard: parseDashboard(storage.getItem(dashboardKey)),
      save: (ids: string[]) => write(key, ids.length ? ids : null),
      saveDashboard: ({ kpiVisible, weeklyRead, showCents }: DashboardPreferences) =>
        write(dashboardKey, { kpiVisible, weeklyRead, showCents }),
      clear() {
        write(key, null);
        write(dashboardKey, null);
      },
    };
  } catch {
    return null;
  }
}
