import { useRef, type MouseEvent, type PointerEvent } from 'react';

interface Drag {
  x: number;
  y: number;
  id: number;
  moved: boolean;
}

/** 直向捲動與縮放留給瀏覽器。一般點按仍由原來的日期按鈕處理。 */
export function useMonthSwipe(turn: (delta: -1 | 1) => void) {
  const drag = useRef<Drag | null>(null);
  const ignoreClick = useRef(false);

  const cancel = () => {
    ignoreClick.current = true;
    drag.current = null;
  };

  return {
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      ignoreClick.current = false;
      if (event.pointerType === 'mouse') return;
      if (!event.isPrimary) return cancel();
      drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      const start = drag.current;
      if (!start || start.id !== event.pointerId) return;
      const dx = Math.abs(event.clientX - start.x);
      const dy = Math.abs(event.clientY - start.y);
      if (dy > 12 && dy > dx) return cancel();
      if (dx > 10) start.moved = true;
    },
    onPointerUp(event: PointerEvent<HTMLDivElement>) {
      const start = drag.current;
      if (!start || start.id !== event.pointerId) return;
      drag.current = null;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      ignoreClick.current = start.moved || Math.hypot(dx, dy) > 10;
      if (Math.abs(dx) < event.currentTarget.clientWidth * 0.24 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
      turn(dx < 0 ? 1 : -1);
    },
    onPointerCancel: cancel,
    onClickCapture(event: MouseEvent<HTMLDivElement>) {
      if (ignoreClick.current && event.detail > 0) {
        event.preventDefault();
        event.stopPropagation();
      }
      ignoreClick.current = false;
    },
  };
}
