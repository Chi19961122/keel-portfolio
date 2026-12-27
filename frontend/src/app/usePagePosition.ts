import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useUiStore, type TabKey } from '@/store/uiStore';

interface View {
  tab: TabKey;
  dayPageDate: string | null;
  journalPageTrade: { id: string } | null;
}

function level(view: View) {
  return view.journalPageTrade ? 2 : view.dayPageDate ? 1 : 0;
}

/** 桌機捲動文件，手機捲動主內容。只在進入明細時保留來源位置，不改動網址。 */
export function usePagePosition(content: RefObject<HTMLElement>, view: View) {
  const { tab, dayPageDate, journalPageTrade } = view;
  const depth = level(view);
  const key = journalPageTrade?.id ?? dayPageDate ?? tab;
  const previous = useRef({ tab, depth, key });
  const [positions, setPositions] = useState<Array<{ top: number; focus?: string }>>([]);

  useLayoutEffect(() => {
    const restoration = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    // 從對話框展開整頁時，焦點已移到對話框內，先記住觸發清單項目的識別。
    let trigger: string | undefined;
    const remember = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || target.closest('[role="dialog"]')) return;
      trigger = target.closest<HTMLElement>('[data-return-focus]')?.dataset.returnFocus;
    };
    document.addEventListener('click', remember, true);
    // 同步擷取，避免切換到較短的內容後瀏覽器先把位置截短。
    const unsubscribe = useUiStore.subscribe((state, prev) => {
      if (state.tab !== prev.tab) {
        setPositions((saved) => saved.length ? [] : saved);
      } else if (level(state) > level(prev)) {
        const position = { top: content.current?.scrollTop || window.scrollY, focus: trigger };
        setPositions((saved) => {
          const next = saved.slice(0, level(prev));
          next[level(prev)] = position;
          return next;
        });
      }
    });
    return () => {
      unsubscribe();
      document.removeEventListener('click', remember, true);
      window.history.scrollRestoration = restoration;
    };
  }, [content]);

  useLayoutEffect(() => {
    const main = content.current;
    const prev = previous.current;
    if (!main || (prev.tab === tab && prev.key === key && prev.depth === depth)) return;
    previous.current = { tab, depth, key };
    const returning = prev.tab === tab && prev.depth > depth;
    const position = returning ? positions[depth] : undefined;
    const top = position?.top ?? 0;
    const scroller = getComputedStyle(main).overflowY === 'auto' ? main : document.scrollingElement;
    scroller?.scrollTo({ top, behavior: 'instant' });
    if (depth !== prev.depth && !document.activeElement?.closest('header')) {
      const trigger = position?.focus
        ? Array.from(main.querySelectorAll<HTMLElement>('[data-return-focus]'))
          .find((element) => element.dataset.returnFocus === position.focus)
        : undefined;
      (trigger ?? main).focus({ preventScroll: true });
    }
  }, [content, tab, depth, key, positions]);

  // 返回頁面須一次掛載原先的控制項，讓上面的 layout effect 可以找回焦點。
  return positions[depth] !== undefined;
}
