import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import { pushLayer } from '@/components/Modal/layerStack';
import { FIT_STATE, ZOOM_STEP, clampScale, wheelFactor, zoomAround, type ZoomState } from '@/lib/zoomMath';
import styles from './ImageLightbox.module.css';

/**
 * 只放行筆記消毒白名單允許的圖片來源（內嵌 base64 的 jpeg／png／gif／webp）；
 * `data:image/svg+xml` 與任何遠端網址都不放大（見 ENGINEERING_SYSTEM 2.5）。
 */
const SAFE_IMG_SRC_RE = /^data:image\/(?:jpeg|png|gif|webp);base64,/;

export function isLightboxSrc(src: string | null | undefined): src is string {
  return typeof src === 'string' && SAFE_IMG_SRC_RE.test(src);
}

interface Props {
  /** 要放大的圖片來源；null 代表關閉。不合白名單的來源一律不顯示。 */
  src: string | null;
  onClose: () => void;
}

/**
 * 圖片放大檢視（lightbox），可縮放：
 * - ＋／－按鈕、滾輪（以游標位置為中心）、鍵盤 `+` `-` `0`；
 * - 放大後可按住圖片拖曳平移；雙擊在「符合視窗」與「實際大小」之間切換。
 * 點圖片以外的遮罩、關閉鈕或 Esc 關閉（點圖片本身不關閉——要留給拖曳與雙擊）。
 * 與 Modal 共用浮層堆疊：疊在筆記視窗之上時，Esc 只關這一層，不會連筆記視窗一起關掉。
 * 層級 55：介於 Modal(50) 與 Dropdown(60) 之間。
 */
export function ImageLightbox({ src, onClose }: Props) {
  const { t } = useTranslation();
  const overlayRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  const open = isLightboxSrc(src);

  const [zoom, setZoom] = useState<ZoomState>(FIT_STATE);
  /** 「符合視窗」時圖片的顯示寬度 ÷ 原始寬度；實際縮放百分比 = scale × fitRatio。 */
  const [fitRatio, setFitRatio] = useState(1);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  // 事件處理要讀最新縮放狀態，但不能因為狀態改變就重綁 document 監聽，所以放 ref（只在 effect／handler 內讀寫）。
  const zoomRef = useRef(zoom);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  /** 視窗中心座標；游標座標要換成「相對視窗中心」才能餵給 zoomAround。 */
  const centerOf = () => {
    const r = overlayRef.current?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: 0, y: 0 };
  };

  const zoomTo = useCallback((nextScale: number, cursor?: { clientX: number; clientY: number }) => {
    const c = centerOf();
    const rel = cursor ? { x: cursor.clientX - c.x, y: cursor.clientY - c.y } : { x: 0, y: 0 };
    setZoom(zoomAround(zoomRef.current, rel, nextScale));
  }, []);

  const measureFit = useCallback(() => {
    const img = imgRef.current;
    if (img && img.naturalWidth > 0) setFitRatio(img.clientWidth / img.naturalWidth);
  }, []);

  /** 實際大小（1:1）對應的 scale。 */
  const actualScale = () => clampScale(1 / (fitRatio || 1));

  const toggleActual = (cursor?: { clientX: number; clientY: number }) => {
    const atFit = Math.abs(zoomRef.current.scale - 1) < 0.01;
    if (atFit && actualScale() > 1.01) zoomTo(actualScale(), cursor);
    else setZoom(FIT_STATE);
  };

  // 換圖或重新開啟時回到「符合視窗」。
  useEffect(() => {
    if (open) setZoom(FIT_STATE);
  }, [open, src]);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const layer = pushLayer();
    closeRef.current?.focus();

    function onKey(e: KeyboardEvent) {
      if (layer.isTop() === false) return;
      if (e.key === 'Escape') {
        onCloseRef.current();
      } else if (e.key === 'Tab') {
        e.preventDefault(); // 焦點只在工具列按鈕與關閉鈕之間，不讓它跑回底下的筆記視窗
        const list = [...(overlayRef.current?.querySelectorAll<HTMLElement>('button') ?? [])];
        if (list.length === 0) return;
        const at = list.indexOf(document.activeElement as HTMLElement);
        const next = e.shiftKey ? (at <= 0 ? list.length - 1 : at - 1) : at === list.length - 1 ? 0 : at + 1;
        list[next].focus();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        zoomTo(zoomRef.current.scale * ZOOM_STEP);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        zoomTo(zoomRef.current.scale / ZOOM_STEP);
      } else if (e.key === '0') {
        e.preventDefault();
        setZoom(FIT_STATE);
      }
    }

    // 滾輪要 preventDefault（不讓背景頁面跟著捲），React 的 onWheel 是 passive，所以手動綁 non-passive。
    const overlay = overlayRef.current;
    function onWheel(e: WheelEvent) {
      e.preventDefault();
      zoomTo(zoomRef.current.scale * wheelFactor(e.deltaY), e);
    }

    document.addEventListener('keydown', onKey);
    overlay?.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('resize', measureFit);
    return () => {
      document.removeEventListener('keydown', onKey);
      overlay?.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', measureFit);
      layer.release(() => previouslyFocused?.focus({ preventScroll: true }));
    };
  }, [open, zoomTo, measureFit]);

  if (!open) return null;

  const percent = Math.round(zoom.scale * fitRatio * 100);
  const atFit = Math.abs(zoom.scale - 1) < 0.01;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return createPortal(
    <div
      ref={overlayRef}
      className={styles.overlay}
      onMouseDown={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t('journal.imageViewer')}
    >
      <button
        ref={closeRef}
        type="button"
        className={styles.close}
        onMouseDown={stop}
        onClick={onClose}
        aria-label={t('journal.closeImage')}
      >
        <Icon name="close" size={20} />
      </button>

      <img
        ref={imgRef}
        className={`${styles.image} ${zoom.scale > 1 ? (dragging ? styles.grabbing : styles.grab) : ''}`}
        style={{ transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})` }}
        src={src}
        alt=""
        draggable={false}
        onLoad={measureFit}
        onMouseDown={(e) => {
          e.stopPropagation(); // 點圖片本身不關閉
          if (zoom.scale <= 1 || e.button !== 0) return;
          e.preventDefault();
          dragRef.current = { px: e.clientX, py: e.clientY, x: zoom.x, y: zoom.y };
          setDragging(true);
          const move = (ev: MouseEvent) => {
            const d = dragRef.current;
            if (!d) return;
            setZoom((z) => ({ ...z, x: d.x + (ev.clientX - d.px), y: d.y + (ev.clientY - d.py) }));
          };
          const up = () => {
            dragRef.current = null;
            setDragging(false);
            window.removeEventListener('mousemove', move);
            window.removeEventListener('mouseup', up);
          };
          window.addEventListener('mousemove', move);
          window.addEventListener('mouseup', up);
        }}
        onDoubleClick={(e) => toggleActual(e)}
      />

      <div className={styles.toolbar} onMouseDown={stop} role="toolbar" aria-label={t('journal.zoomToolbar')}>
        <button
          type="button"
          className={styles.toolBtn}
          onClick={() => zoomTo(zoom.scale / ZOOM_STEP)}
          aria-label={t('journal.zoomOut')}
        >
          <Icon name="minus" />
        </button>
        <button
          type="button"
          className={`${styles.toolBtn} ${styles.percent} mono`}
          onClick={() => setZoom(FIT_STATE)}
          aria-label={t('journal.zoomFit')}
        >
          {percent}%
        </button>
        <button
          type="button"
          className={styles.toolBtn}
          onClick={() => zoomTo(zoom.scale * ZOOM_STEP)}
          aria-label={t('journal.zoomIn')}
        >
          <Icon name="plus" />
        </button>
        <span className={styles.sep} aria-hidden="true" />
        <button type="button" className={styles.toolBtn}
          aria-label={atFit ? t('journal.zoomActual') : t('journal.zoomFit')} onClick={() => toggleActual()}>
          <Icon name={atFit ? 'expand' : 'fit'} />
        </button>
      </div>
    </div>,
    document.body,
  );
}
