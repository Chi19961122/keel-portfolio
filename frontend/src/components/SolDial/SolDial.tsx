import { useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { solDayAt } from '@/lib/solDial';
import { SolPaper } from './SolPaper';
import styles from './SolDial.module.css';

interface Props {
  values: readonly (number | null)[];
  hidden: boolean;
  day: number;
  currentDay: number;
  onPreview: (n: number | null) => void;
  onSelect: (n: number) => void;
  onUnavailable: () => void;
  children: ReactNode;
}

interface Gesture {
  id: number;
  x: number;
  y: number;
  day: number;
  button: HTMLButtonElement | null;
  moved: boolean;
  host: HTMLDivElement;
}

function hit(e: PointerEvent<HTMLDivElement>, count: number) {
  const rect = e.currentTarget.getBoundingClientRect();
  return solDayAt((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height, count);
}

/** 讓日期按鈕保留原生 click、Tab 和鍵盤導覽。只有拖動才接管日期按鈕的指標。 */
export function SolDial({ values, day, currentDay, hidden, onPreview, onSelect, onUnavailable, children }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const ignoreClick = useRef(false);
  const cancel = useCallback(() => {
    const active = gesture.current;
    if (!active) return;
    gesture.current = null;
    ignoreClick.current = true;
    if (active.host.hasPointerCapture(active.id)) active.host.releasePointerCapture(active.id);
    onPreview(null);
    setHover(null);
  }, [onPreview]);

  useEffect(() => {
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') cancel(); };
    window.addEventListener('keydown', escape);
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('keydown', escape);
      window.removeEventListener('blur', cancel);
    };
  }, [cancel]);

  function start(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary) return cancel();
    ignoreClick.current = false;
    if (e.button !== 0) return;
    const target = (e.target as Element).closest('button');
    if (target?.disabled) return;
    const n = target ? Number(target.dataset.date?.slice(-2) ?? currentDay) : hit(e, values.length);
    if (!n) return;
    gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, day: n, moved: false,
      button: target, host: e.currentTarget };
    if (target && e.pointerType === 'touch') e.preventDefault();
    if (!target) {
      e.currentTarget.setPointerCapture(e.pointerId);
      onPreview(n);
    }
    setHover(null);
  }

  function move(e: PointerEvent<HTMLDivElement>) {
    const active = gesture.current;
    const n = hit(e, values.length);
    if (!active) {
      if (e.pointerType === 'mouse' && !e.buttons) setHover(n);
      return;
    }
    if (active.id !== e.pointerId) return;
    if (!active.moved && Math.hypot(e.clientX - active.x, e.clientY - active.y) > 6) {
      if (active.button && !active.button.dataset.date) return cancel();
      active.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (active.moved && n && active.day !== n) {
      active.day = n;
      onPreview(n);
    }
  }

  function finish(e: PointerEvent<HTMLDivElement>) {
    const active = gesture.current;
    if (!active || active.id !== e.pointerId) return;
    gesture.current = null;
    if (active.button && !active.moved) {
      // 拖曳後隨即輕觸，瀏覽器有時會抑制合成 click。以本次放手啟動一次，
      // 保留鍵盤與輔具的原生 click，擋掉同一手勢稍後送來的第二次點擊。
      if (e.pointerType === 'touch' && Math.hypot(e.clientX - active.x, e.clientY - active.y) <= 6) {
        ignoreClick.current = true;
        active.button.click();
      }
      return;
    }
    ignoreClick.current = true;
    onPreview(null);
    const n = hit(e, values.length);
    if (n && n !== currentDay) onSelect(n);
  }

  return (
    <div className={styles.dial} data-sol-dial="" onPointerDown={start} onPointerMove={move}
      onPointerUp={finish} onPointerCancel={cancel} onPointerLeave={() => setHover(null)}
      onLostPointerCapture={(e) => { if (e.target === e.currentTarget) cancel(); }}
      onClickCapture={(e) => {
        if (ignoreClick.current && e.detail > 0) {
          e.preventDefault();
          e.stopPropagation();
        }
        ignoreClick.current = false;
      }}>
      <div className={styles.track} aria-hidden="true" />
      <SolPaper values={values} day={day} hover={hover} hidden={hidden} onUnavailable={onUnavailable} />
      {children}
    </div>
  );
}
