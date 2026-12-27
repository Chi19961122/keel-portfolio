import { useCallback, useEffect } from 'react';
import { onlineManager, useQueryClient, type QueryClient } from '@tanstack/react-query';

type View = { preload: (client: QueryClient) => Promise<void> };

export function canPrepareView() {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } };
  return !document.hidden && onlineManager.isOnline() && navigator.onLine !== false && !connection?.saveData
    && connection?.effectiveType !== 'slow-2g' && connection?.effectiveType !== '2g';
}

/** 目前頁面先完成。僅在前景且閒置時準備常用操作，不預取交易或筆記。 */
export function useViewPreparation(current: View, next: View | null, later?: View) {
  const client = useQueryClient();
  const prepare = useCallback((view: View) => {
    if (canPrepareView()) void view.preload(client);
  }, [client]);

  useEffect(() => {
    if ((!next && !later) || !canPrepareView()) return;
    let cancelled = false;
    let delay: number | undefined;
    let idle: number | undefined;
    // 切頁或登出時取消尚未開始的工作。每批間留一段空檔，避免搶走眼前表單的頻寬。
    const schedule = (view: View, following?: View, wait = 300) => {
      if (cancelled || !canPrepareView()) return;
      const run = () => {
        if (cancelled || !canPrepareView()) return;
        void view.preload(client).then(() => {
          if (following) schedule(following, undefined, 60);
        });
      };
      delay = window.setTimeout(() => {
        if (window.requestIdleCallback) idle = window.requestIdleCallback(run, { timeout: 1000 });
        else run();
      }, wait);
    };
    void current.preload(client).then(() => {
      if (next) schedule(next, later);
      else if (later) schedule(later);
    });
    return () => {
      cancelled = true;
      window.clearTimeout(delay);
      if (idle !== undefined) window.cancelIdleCallback(idle);
    };
  }, [client, current, next, later]);
  return prepare;
}
