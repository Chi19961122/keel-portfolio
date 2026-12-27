import type { AccountNames } from '@/lib/accountLabel';

/** 清單沿用頁首短名。輔助名稱保留平台，重名時一律顯示完整名稱。 */
export function AccountName({ entry, fallback = '—' }: { entry?: AccountNames; fallback?: string }) {
  if (!entry) return fallback;
  const { full, short } = entry;
  if (full === short) return full;
  return <><span className="sr-only">{full.slice(0, -short.length)}</span><span>{short}</span></>;
}
