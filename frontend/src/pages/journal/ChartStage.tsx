import {
  forwardRef, useCallback, useImperativeHandle, useLayoutEffect, useRef, useState,
  type KeyboardEvent, type PointerEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import { chartBounds, chartLabels, chartZoom, centerPoint, inChart, type Point } from '@/lib/chartViewport';
import { FIT_STATE, ZOOM_STEP, wheelFactor } from '@/lib/zoomMath';
import type { Pin } from '@/lib/chartReview';
import styles from './ChartReview.module.css';

export interface StageHandle {
  fit: () => void;
  toggle: () => void;
  reveal: (point: Point) => void;
}

interface Props {
  image: HTMLImageElement;
  src: string;
  pins: Pin[];
  active: number | null;
  mark: boolean;
  onZoom: (zoomed: boolean) => void;
  onAdd: (position: Point) => void;
  onFocus: (index: number) => void;
  onMove: (index: number, position: Point) => void;
}

const middle = { x: .5, y: .5 };
const arrows: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
};
interface Drag {
  id: number;
  start: Point;
  origin: Point;
  pin?: number;
  moved: boolean;
}
function pinch(touches: TouchList) {
  const [a, b] = [touches[0], touches[1]];
  return {
    x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2,
    distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
  };
}

/** 圖片移動時只更新檢視，放開標記時才寫回一次。 */
export const ChartStage = forwardRef<StageHandle, Props>(function ChartStage(
  { image, src, pins, active, mark, onZoom, onAdd, onFocus, onMove }, ref,
) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const photo = useRef<HTMLButtonElement>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const [preview, setPreview] = useState<{ index: number; point: Point } | null>(null);
  const [panning, setPanning] = useState(false);
  const [cursor, setCursor] = useState(middle);
  const [frame, setFrame] = useState({ width: 1, height: 1, ratio: 2 });
  const [zoom, setZoom] = useState(FIT_STATE);
  const { width, height, left, top, view } = chartBounds(frame, zoom);
  const magnified = view.scale > 1;
  const points = preview ? pins.map((p, i) => preview.index === i ? preview.point : p) : pins;
  const labels = chartLabels(points, width, height);

  useLayoutEffect(() => {
    const node = box.current;
    if (!node) return;
    const measure = () => {
      setFrame({ width: node.clientWidth, height: node.clientHeight, ratio: image.naturalWidth / image.naturalHeight || 2 });
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(node);
    image.addEventListener('load', measure);
    return () => { observer?.disconnect(); image.removeEventListener('load', measure); };
  }, [image]);

  useLayoutEffect(() => { onZoom(magnified); }, [magnified, onZoom]);
  const toggle = useCallback((point?: Point) => {
    setZoom(prev => prev.scale > 1 ? FIT_STATE : chartZoom(frame, prev, 2.25, point));
  }, [frame]);
  useImperativeHandle(ref, () => ({
    fit: () => setZoom(FIT_STATE),
    toggle,
    reveal: point => {
      setZoom(prev => centerPoint(frame, prev, point));
      box.current?.scrollIntoView({ block: 'nearest' });
    },
  }), [toggle, frame]);

  // 進入標記模式時將準星放在目前看得見的圖片中心。鍵盤才顯示準星。
  useLayoutEffect(() => {
    if (!mark) return;
    const target = photo.current;
    const stage = box.current;
    if (!target || !stage) return;
    target.focus({ preventScroll: true });
    if (!stage.hasAttribute('data-zoom')) { setCursor(middle); return; }
    const rect = target.getBoundingClientRect();
    const area = stage.getBoundingClientRect();
    if (rect.width && rect.height) setCursor(inChart({
      x: (area.left + area.width / 2 - rect.left) / rect.width,
      y: (area.top + area.height / 2 - rect.top) / rect.height,
    }));
  }, [mark]);

  // 一般捲動仍留給筆記。雙指縮放與觸控板縮放固定在手指或游標下的價位。
  useLayoutEffect(() => {
    const node = box.current;
    if (!node) return;
    let last: ReturnType<typeof pinch> | undefined;
    const relative = (x: number, y: number) => {
      const r = node.getBoundingClientRect();
      return { x: x - r.left - r.width / 2, y: y - r.top - r.height / 2 };
    };
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.altKey) return;
      e.preventDefault();
      const point = relative(e.clientX, e.clientY);
      setZoom(prev => chartZoom(frame, prev, prev.scale * wheelFactor(e.deltaY), point));
    };
    const begin = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      if (e.cancelable) e.preventDefault();
      last = pinch(e.touches);
      drag.current = null;
      suppressClick.current = true;
      setPreview(null);
      setPanning(false);
    };
    const move = (e: TouchEvent) => {
      if (!last || e.touches.length !== 2) return;
      if (e.cancelable) e.preventDefault();
      const start = last;
      const now = pinch(e.touches);
      last = now;
      if (!start.distance) return;
      const point = relative(start.x, start.y);
      setZoom(prev => {
        const zoomed = chartZoom(frame, prev, prev.scale * now.distance / start.distance, point);
        return chartBounds(frame, { ...zoomed, x: zoomed.x + now.x - start.x, y: zoomed.y + now.y - start.y }).view;
      });
    };
    const end = () => { last = undefined; };
    node.addEventListener('wheel', wheel, { passive: false });
    node.addEventListener('touchstart', begin, { passive: false });
    node.addEventListener('touchmove', move, { passive: false });
    node.addEventListener('touchend', end);
    node.addEventListener('touchcancel', end);
    return () => {
      node.removeEventListener('wheel', wheel);
      node.removeEventListener('touchstart', begin);
      node.removeEventListener('touchmove', move);
      node.removeEventListener('touchend', end);
      node.removeEventListener('touchcancel', end);
    };
  }, [frame]);

  function start(e: PointerEvent<HTMLButtonElement>, pin?: number) {
    if (e.button !== 0 || !e.isPrimary) return;
    suppressClick.current = false;
    if (!magnified && pin === undefined) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      id: e.pointerId, start: { x: e.clientX, y: e.clientY }, moved: false,
      pin, origin: pin === undefined ? view : pins[pin],
    };
  }

  function update(e: PointerEvent, finish = false) {
    const gesture = drag.current;
    if (!gesture || gesture.id !== e.pointerId) return;
    const { start: from, origin, pin } = gesture;
    const dx = e.clientX - from.x;
    const dy = e.clientY - from.y;
    if (finish) drag.current = null;
    if (!gesture.moved && Math.hypot(dx, dy) < 6) return;
    gesture.moved = true;
    suppressClick.current = true;
    if (pin !== undefined) {
      const point = inChart({ x: origin.x + dx / width, y: origin.y + dy / height });
      setPreview(finish ? null : { index: pin, point });
      if (finish) onMove(pin, point);
    } else {
      setPanning(!finish);
      setZoom(chartBounds(frame, { scale: view.scale, x: origin.x + dx, y: origin.y + dy }).view);
    }
  }

  function cancel() {
    drag.current = null;
    setPreview(null);
    setPanning(false);
  }

  function key(e: KeyboardEvent, pin?: number) {
    if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    const step = arrows[e.key];
    if (step && (mark || pin !== undefined)) {
      e.preventDefault();
      const from = pin === undefined ? cursor : pins[pin];
      const amount = (e.shiftKey ? .005 : .02) / view.scale;
      const next = inChart({ x: from.x + step.x * amount, y: from.y + step.y * amount });
      if (pin === undefined) setCursor(next);
      else onMove(pin, next);
      if (magnified) setZoom(centerPoint(frame, view, next));
    } else if (step && magnified) {
      e.preventDefault();
      setZoom(chartBounds(frame, { ...view, x: view.x - step.x * 60, y: view.y - step.y * 60 }).view);
    } else if (['+', '=', '-', '0'].includes(e.key)) {
      e.preventDefault();
      setZoom(chartZoom(frame, view, e.key === '0' ? 1 : view.scale * (e.key === '-' ? 1 / ZOOM_STEP : ZOOM_STEP)));
    }
  }

  return <div ref={box} className={styles.stage} data-zoom={magnified || undefined}
    onPointerMove={e => update(e)} onPointerUp={e => update(e, true)} onPointerCancel={cancel} onLostPointerCapture={cancel}>
    <div className={styles.surface} style={{ width, height, transform: 'translate3d(' + left + 'px,' + top + 'px,0)' }}>
      <button ref={photo} type="button" className={styles.photo} data-mark={mark || undefined} data-pan={panning || undefined}
        aria-label={t(mark ? 'gallery.place' : magnified ? 'gallery.pan' : 'gallery.view')}
        onPointerDown={e => start(e)} onKeyDown={e => key(e)}
        onClick={e => {
          if (e.detail && suppressClick.current) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const x = e.clientX - rect.left;
          const y = e.clientY - rect.top;
          if (mark) onAdd(e.detail ? inChart({ x: x / rect.width, y: y / rect.height }) : cursor);
          else toggle(e.detail ? { x: x - width / 2, y: y - height / 2 } : undefined);
        }}>
        <img src={src} alt="" draggable={false} />
        {mark && <span className={styles.cursor} style={{ left: cursor.x * 100 + '%', top: cursor.y * 100 + '%' }}><Icon name="target" /></span>}
      </button>
      {points.map(({ x, y }, i) => {
        const label = labels[i];
        const name = t('gallery.point', { n: i + 1 });
        return <div key={i} className={styles.anchor} data-active={active === i || preview?.index === i || undefined}
          style={{ left: x * 100 + '%', top: y * 100 + '%' }}>
          <svg aria-hidden="true" width="1" height="1"><line x1="0" y1="0" x2={label.x - x * width} y2={label.y - y * height} /></svg>
          <button type="button" className={styles.pin} aria-label={name} data-hint={pins[i].text.trim() || name}
            style={{ left: label.x - x * width, top: label.y - y * height }}
            onPointerDown={e => start(e, i)} onKeyDown={e => key(e, i)}
            onClick={e => { if (!e.detail || !suppressClick.current) onFocus(i); }}>{i + 1}</button>
        </div>;
      })}
    </div>
  </div>;
});
