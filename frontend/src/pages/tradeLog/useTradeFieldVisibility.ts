import { useLayoutEffect, useRef } from 'react';

/** 上方表單隨面板自然捲動。下方試算及儲存共用一列，焦點不能被它遮住。 */
export function useTradeFieldVisibility() {
  const formRef = useRef<HTMLDivElement>(null);
  const saveDockRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const form = formRef.current;
    const footer = saveDockRef.current?.parentElement;
    const dialog = form?.closest<HTMLElement>('[role="dialog"]');
    if (!form || !footer || !dialog) return;
    let frame = 0;
    const adjust = () => {
      const field = document.activeElement;
      if (!(field instanceof HTMLElement) || !form.contains(field)) return;
      const top = dialog.getBoundingClientRect().top + 6;
      const bottom = footer.getBoundingClientRect().top - 6;
      const rect = field.getBoundingClientRect();
      if (rect.top < top || rect.bottom > bottom) {
        dialog.scrollTop += (rect.top + rect.bottom - top - bottom) / 2;
      }
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(adjust);
    };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    observer?.observe(form);
    observer?.observe(footer);
    observer?.observe(dialog);
    form.addEventListener('focusin', schedule);
    window.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      form.removeEventListener('focusin', schedule);
      window.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
    };
  }, []);

  return { formRef, saveDockRef };
}
