import { useEffect, useState } from 'react';

/**
 * 訂閱 CSS media query 的符合狀態（供需要 JS 分支的響應式版型使用，
 * 例如手機三分頁 sheet 與桌面 modal 的切換）。SSR/無 matchMedia 時回傳 false。
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);

  return matches;
}
