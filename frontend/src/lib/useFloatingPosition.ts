import { useLayoutEffect, useState, type RefObject } from 'react';

export interface FloatingPosition {
  left: number;
  width: number;
  maxHeight: number;
  placement: 'below' | 'above';
  /** 貼下緣展開時設定（viewport top）。 */
  top?: number;
  /** 貼上緣展開時設定（viewport bottom）。 */
  bottom?: number;
}

/** 優先緊鄰觸發器。空間不足才向畫面內移，超過視窗的高度交給面板內部捲動。 */
export function fitFloatingPanel(
  rect: Pick<DOMRect, 'top' | 'bottom' | 'left' | 'width'>,
  viewportWidth: number, viewportHeight: number, desiredHeight: number, desiredWidth?: number,
): FloatingPosition {
  const margin = 8;
  const width = Math.min(desiredWidth ?? rect.width, Math.max(0, viewportWidth - 2 * margin));
  const left = Math.max(margin, Math.min(rect.left, viewportWidth - margin - width));
  const maxHeight = Math.min(desiredHeight, Math.max(0, viewportHeight - 2 * margin));
  const below = viewportHeight - rect.bottom;
  const above = rect.top;
  const clamp = (edge: number) => Math.max(margin, Math.min(edge, viewportHeight - margin - maxHeight));
  return below < maxHeight + margin + 6 && above > below
    ? { width, left, maxHeight, placement: 'above', bottom: clamp(viewportHeight - rect.top + 6) }
    : { width, left, maxHeight, placement: 'below', top: clamp(rect.bottom + 6) };
}

/**
 * 計算「portal 到 document.body」浮動面板（Dropdown 選單／日期選單）的 `position:fixed` 座標：
 * 貼齊觸發元素、下方空間不足時改往上展開（用 `bottom` 而非量測面板實際高度）、
 * 靠右溢出視窗時往左收回。掛 `scroll`（含祖先捲動，capture）／`resize` 監聽即時重算。
 *
 * 面板改 portal 到 body 是為了跳出 Modal `.panel` 的 `overflow-y:auto` 容器——
 * 選單原本以 `position:absolute` 相對觸發元素定位時，即使視覺上蓋在內容之上，
 * 仍會被瀏覽器計入該捲動容器的 scrollHeight，導致 Modal 展開下拉時憑空長出捲軸。
 */
export function useFloatingPosition(
  triggerRef: RefObject<HTMLElement | null>,
  open: boolean,
  panelHeightEstimate: number,
  panelWidth?: number,
  listbox = false,
): FloatingPosition | null {
  const [pos, setPos] = useState<FloatingPosition | null>(null);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }

    const update = () => {
      const el = triggerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const width = document.documentElement.clientWidth || window.innerWidth;
      const height = window.innerHeight;
      // 選項可以在清單內捲動。不用面板蓋住觸發鈕，讓使用者仍能原位收合。
      const space = Math.max(rect.top, height - rect.bottom) - 14;
      const limit = listbox ? Math.min(panelHeightEstimate, Math.max(58, space)) : panelHeightEstimate;
      const requested = listbox ? Math.max(rect.width, panelWidth ?? 0) : panelWidth;
      setPos(fitFloatingPanel(rect, width, height, limit, requested));
    };

    update();
    // capture:true 也接住祖先容器（如 Modal .panel）的捲動事件。
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [open, triggerRef, panelHeightEstimate, panelWidth, listbox]);

  return pos;
}
