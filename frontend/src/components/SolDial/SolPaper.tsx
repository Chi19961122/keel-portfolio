import { useLayoutEffect, useRef, useState } from 'react';
import { useUiStore } from '@/store/uiStore';
import { relief } from './relief';
import { coverWave, coverDay } from './cover';
import styles from './SolPaper.module.css';

interface Props {
  values: readonly (number | null)[];
  day: number;
  hover?: number | null;
  hidden?: boolean;
  decorative?: boolean;
  night?: boolean;
  onUnavailable?: () => void;
}

/** 畫布只有材質和刻度。日期按鈕、鍵盤操作和讀屏資訊由外層的 HTML 提供。 */
export function SolPaper({ values, day, hover, hidden = false, decorative = false, night, onUnavailable }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const paper = useRef<ReturnType<typeof relief>>();
  const dark = useUiStore((s) => night ?? (s.theme === 'dark'));
  const [failed, setFailed] = useState(false);
  const selection = useRef({ day, hover });
  const prepared = useRef(false);
  useLayoutEffect(() => {
    selection.current = { day, hover };
    if (prepared.current && day > 0 && day <= values.length) paper.current?.select(day - 1, hover ? hover - 1 : -1, true);
  }, [day, hover, values.length]);

  // 交給瀏覽器在排版後、繪製前提供尺寸。掛載時強制量寬會連帶阻塞每日筆記的讀取。
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (failed || !canvas || !values.length) return;
    let last = 0;
    const paint = (width: number) => {
      const pixels = Math.round(width * Math.max(devicePixelRatio, 2));
      if (!pixels || last === pixels) return;
      last = pixels;
      try {
        const face = paper.current ??= relief(canvas);
        face.dispose();
        face.prepare(values, hidden, dark, decorative, pixels);
        prepared.current = true;
        const current = selection.current;
        if (current.day > 0 && current.day <= values.length) {
          face.select(current.day - 1, current.hover ? current.hover - 1 : -1);
        }
      } catch {
        paper.current = undefined;
        setFailed(true);
        onUnavailable?.();
      }
    };
    const resize = () => paint(canvas.getBoundingClientRect().width);
    const observer = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(([entry]) => paint(entry.contentRect.width)) : null;
    if (observer) observer.observe(canvas);
    else {
      resize();
      window.addEventListener('resize', resize);
    }
    return () => {
      prepared.current = false;
      observer?.disconnect();
      if (!observer) window.removeEventListener('resize', resize);
      paper.current?.dispose();
    };
  }, [values, hidden, dark, decorative, onUnavailable, failed]);

  return failed ? null : <canvas className={styles.paper} width={0} height={0} aria-hidden="true" ref={ref} />;
}

export function SolSculpture({ className, night }: { className?: string; night?: boolean }) {
  return (
    <div className={`${styles.sculpture} ${className ?? ''}`} aria-hidden="true">
      <SolPaper values={coverWave} day={coverDay} night={night} decorative />
    </div>
  );
}
