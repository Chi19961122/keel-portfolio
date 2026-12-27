import { startTransition, useEffect, useState } from 'react';

// 首屏先呈現，圖表留到閒置或首次捲動。需要還原清單捲動及焦點時立即建立。
export function useChartMount(loading: boolean, returning: boolean) {
  const [ready, setReady] = useState(returning);
  useEffect(() => {
    if (ready || loading) return;
    let idle: number | undefined;
    const show = () => setReady(true);
    const frame = requestAnimationFrame(() => {
      const mount = () => startTransition(show);
      if (window.requestIdleCallback) idle = window.requestIdleCallback(mount, { timeout: 350 });
      else mount();
    });
    window.addEventListener('scroll', show, { capture: true, passive: true });
    return () => {
      cancelAnimationFrame(frame);
      if (idle !== undefined) window.cancelIdleCallback(idle);
      window.removeEventListener('scroll', show, true);
    };
  }, [loading, ready]);
  return ready;
}
