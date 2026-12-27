import { useSyncExternalStore } from 'react';
import { today, todayISO } from './today';

const subscribers = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

function scheduleMidnight() {
  clearTimeout(timer);
  const now = today();
  const next = new Date(now);
  next.setHours(24, 0, 0, 0);
  timer = setTimeout(refresh, next.getTime() - now.getTime());
}

function refresh() {
  scheduleMidnight();
  subscribers.forEach((notify) => notify());
}

function subscribe(notify: () => void) {
  subscribers.add(notify);
  if (subscribers.size === 1) {
    scheduleMidnight();
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
  }
  return () => {
    subscribers.delete(notify);
    if (subscribers.size === 0) {
      clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      document.removeEventListener('visibilitychange', refresh);
    }
  };
}

/** 多個畫面共用本機日期。午夜、睡眠恢復及回前景時重新核對，只在日期改變時通知 React 重繪。 */
export function useLocalDate() {
  return useSyncExternalStore(subscribe, todayISO);
}
