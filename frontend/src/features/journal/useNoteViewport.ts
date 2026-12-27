import { useLayoutEffect, type RefObject } from 'react';

/** 先顯示編輯器內的游標，再調整外層捲動。筆記可能很長，不能永遠對齊第一行。 */
function writingLine(box: HTMLElement) {
  const bounds = box.getBoundingClientRect();
  const selection = window.getSelection();
  const caret = selection?.rangeCount && selection.isCollapsed && box.contains(selection.focusNode)
    ? selection.getRangeAt(0).getBoundingClientRect?.() : null;
  if (!caret?.height) return { top: bounds.top, bottom: bounds.top + parseFloat(getComputedStyle(box).lineHeight) };

  const before = box.scrollTop;
  if (caret.bottom > bounds.bottom) box.scrollTop += Math.ceil(caret.bottom - bounds.bottom);
  else if (caret.top < bounds.top) box.scrollTop -= Math.ceil(bounds.top - caret.top);
  const delta = box.scrollTop - before;
  return { top: caret.top - delta, bottom: caret.bottom - delta };
}

/** 鍵盤可在取得焦點後才出現。只捲動目前的面板或頁面，不重設焦點或選取。 */
export function useNoteViewport(ref: RefObject<HTMLDivElement>, ready: boolean) {
  useLayoutEffect(() => {
    const box = ref.current;
    const area = box?.closest<HTMLElement>('[data-sheet-scroll], [role="dialog"], main');
    if (!ready || !box || !area) return;
    const viewport = window.visualViewport;
    let frame = 0;
    const clearInset = () => {
      area.removeAttribute('data-note-occluded');
      area.style.removeProperty('--note-inset');
    };
    const adjust = () => {
      if (document.activeElement !== box || (viewport && viewport.scale !== 1)) return;
      const inner = getComputedStyle(area).overflowY === 'auto';
      const scroll = inner ? area : document.documentElement;
      const style = getComputedStyle(scroll);
      const bounds = inner ? area.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
      const viewTop = viewport?.offsetTop ?? 0;
      const viewBottom = viewTop + (viewport?.height ?? window.innerHeight);
      const top = Math.max(bounds.top, viewTop) + (parseFloat(style.scrollPaddingTop) || 8);
      const bottom = Math.min(bounds.bottom - (parseFloat(style.scrollPaddingBottom) || 8), viewBottom - 10);
      if (bottom <= top) return;
      const line = writingLine(box);
      // 只縮小 visualViewport 時，末筆日記下方也要留有足夠的可捲動空間。
      const covered = bounds.bottom - viewBottom;
      if (covered > 0) {
        area.style.setProperty('--note-inset', `${covered}px`);
        area.toggleAttribute('data-note-occluded', true);
      } else clearInset();
      // 短面板只有第一行露出時，鍵盤剛好沒擋住游標也很難續寫。
      // 開頭預留約四行；長文則仍以當前輸入行為準，不把游標拉回頂端。
      let end = line.bottom;
      if (area.hasAttribute('data-sheet-scroll')) {
        const boxRect = box.getBoundingClientRect();
        const room = Math.min(boxRect.height, 4 * parseFloat(getComputedStyle(box).lineHeight), (bottom - top) * 0.65);
        end = Math.max(end, boxRect.top + room);
      }
      if (line.top < top) scroll.scrollTop -= Math.ceil(top - line.top);
      else if (end > bottom) scroll.scrollTop += Math.ceil(end - bottom);
    };
    const schedule = () => {
      if (document.activeElement !== box) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(adjust);
    };
    const clear = () => {
      cancelAnimationFrame(frame);
      clearInset();
    };
    schedule();
    box.addEventListener('focus', schedule);
    box.addEventListener('input', schedule);
    box.addEventListener('blur', clear);
    window.addEventListener('resize', schedule);
    viewport?.addEventListener('resize', schedule);
    return () => {
      clear();
      box.removeEventListener('focus', schedule);
      box.removeEventListener('input', schedule);
      box.removeEventListener('blur', clear);
      window.removeEventListener('resize', schedule);
      viewport?.removeEventListener('resize', schedule);
    };
  }, [ref, ready]);
}
