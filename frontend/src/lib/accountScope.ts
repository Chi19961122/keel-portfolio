import type { Platform } from '@/types/trade';

/** 偏好只記錄去重後的帳戶代碼，永遠不能取代伺服器核對的帳戶清單。 */
export function parseSelection(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) && value.every((id) => typeof id === 'string' && id.trim())
      ? [...new Set<string>(value)]
      : [];
  } catch {
    return [];
  }
}

/** 保留手動選取的封存帳戶。第一次／全失效時優先使用第一個未封存帳戶。 */
export function resolveAccountIds(platforms: Platform[], preferred: string[]): string[] {
  const accounts = platforms.flatMap((p) => p.accounts);
  const valid = new Set(accounts.map((account) => account.id));
  const kept = preferred.filter((id) => valid.has(id));
  if (kept.length) return kept;
  const fallback = accounts.find((a) => !a.archivedAt) ?? accounts[0];
  return fallback ? [fallback.id] : [];
}
