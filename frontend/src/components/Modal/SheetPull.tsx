import { useRef, type PointerEvent } from 'react';
import styles from './Modal.module.css';

type HandleEvent = PointerEvent<HTMLDivElement>;

/** 只接手把手上的單指下拖。鬆手後仍由擁有視窗的表單決定能否關閉。 */
export function SheetPull({ onDismiss }: { onDismiss: () => void }) {
  const start = useRef<{ id: number; x: number; y: number }>();
  const finish = (e: HandleEvent, released = false) => {
    const anchor = start.current;
    if (!anchor || anchor.id !== e.pointerId) return;
    start.current = undefined;
    const sheet = e.currentTarget.parentElement;
    if (!sheet) return;
    sheet.removeAttribute('data-pulling');
    sheet.style.removeProperty('translate');
    const dy = e.clientY - anchor.y;
    const threshold = Math.max(54, Math.min(98, sheet.clientHeight * .18));
    if (released && dy >= threshold && dy > Math.abs(e.clientX - anchor.x)) onDismiss();
  };

  return (
    <div aria-hidden="true" className={styles.pull} data-sheet-pull=""
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        const anchor = start.current;
        const sheet = e.currentTarget.parentElement;
        if (!anchor || anchor.id !== e.pointerId || !sheet) return;
        const dy = Math.max(0, e.clientY - anchor.y);
        sheet.setAttribute('data-pulling', '');
        sheet.style.translate = `0 ${Math.min(dy, 108) + Math.max(0, dy - 108) * .25}px`;
      }}
      onPointerUp={(e) => finish(e, true)}
      onLostPointerCapture={(e) => finish(e)}
      onPointerCancel={(e) => finish(e)}
    />
  );
}
