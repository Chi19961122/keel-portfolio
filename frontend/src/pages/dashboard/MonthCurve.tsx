import { createContext, memo, useContext, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Customized, Line, LineChart, ReferenceLine, ReferenceDot, XAxis, YAxis } from 'recharts';
import { PORTFOLIO } from '@/lib/apiConfig';
import { useUiStore } from '@/store/uiStore';
import { costLabel } from '@/features/kpi/etfCalendar';
import { PlotSlider } from '@/components/PlotSlider/PlotSlider';
import { toMetricsLang } from '@/i18n';
import { fmtMoneyExact, fmtFullDate } from '@/lib/format';
import type { monthCurve } from '@/lib/metrics';
import styles from './MonthCurve.module.css';

interface Props {
  points: ReturnType<typeof monthCurve>['points'];
  date: string;
  onPreview: (day: number | null) => void;
  onSelect: (day: number) => void;
}

type DotProps = ComponentProps<typeof ReferenceDot>;
interface ChartAxes {
  xAxisMap?: Record<number, DotProps['xAxis']>;
  yAxisMap?: Record<number, DotProps['yAxis']>;
}

// Recharts 提供座標軸和縮放。拖曳只更新游標，不為了移動兩個點反覆計算整條曲線。
const Preview = createContext<Props['points'][number] | null>(null);
function Cursor({ xAxisMap, yAxisMap }: ChartAxes) {
  const point = useContext(Preview);
  if (!point || !xAxisMap?.[0] || !yAxisMap?.[0]) return null;
  const coords = { xAxis: xAxisMap[0], yAxis: yAxisMap[0], x: point.day, y: point.value };
  return <>
    <ReferenceDot {...coords} r={11} fill="var(--sun)" fillOpacity={0.14} stroke="none" />
    <ReferenceDot {...coords} r={5.5} fill="var(--sun)" stroke="var(--bg)" strokeWidth={2} />
  </>;
}

const Plot = memo(function Plot({ points, width, height }: Pick<Props, 'points'> & { width: number; height: number }) {
  return (
    <LineChart width={width} height={height} data={points} accessibilityLayer={false}
      margin={{ top: 12, right: 10, left: 10, bottom: 12 }}>
      <XAxis dataKey="day" type="number" domain={[1, points.length]} hide />
      <YAxis hide domain={[(min: number) => Math.min(min, 0), (max: number) => Math.max(max, 0)]} />
      <ReferenceLine y={0} stroke="var(--line-strong)" strokeDasharray="2 5" />
      <Line dataKey="value" type="linear" dot={false} isAnimationActive={false}
        stroke="var(--ink)" strokeWidth={1.7} strokeLinejoin="round" strokeLinecap="round" />
      <Customized component={<Cursor />} />
    </LineChart>
  );
});

/** 重點與滑桿共用自然日序號及邊距。拖動只更新預覽，放手才更換正在編輯的帳本。 */
export const MonthCurve = memo(function MonthCurve({ points, date, onSelect, onPreview }: Props) {
  const { i18n, t } = useTranslation();
  const drag = useRef<number | null>(null);
  // ResponsiveContainer 掛載時會同步量尺寸，阻塞同一畫面稍後才訂閱的每日筆記。
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number }>();
  useLayoutEffect(() => {
    const box = host.current;
    if (!box) return;
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const width = Math.round(contentRect.width);
      const height = Math.round(contentRect.height);
      setSize((prev) => prev?.width === width && prev.height === height ? prev : { width, height });
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  const showCents = useUiStore(s => s.showCents);
  const day = Number(date.slice(-2));
  const selected = points[day - 1];
  if (!selected) return null;
  const amount = PORTFOLIO ? costLabel(selected.value, showCents) : fmtMoneyExact(selected.value);
  const end = points.length;
  const cancel = () => {
    drag.current = null;
    onPreview(null);
  };

  return (
    <div ref={host} className={styles.curve}
      onPointerDownCapture={(e) => { if (e.isPrimary && e.button === 0) drag.current = day; }}
      onPointerUpCapture={() => {
        const n = drag.current;
        cancel();
        if (n !== null) onSelect(n);
      }}
      onBlur={cancel} onPointerCancel={cancel}
      onKeyDown={(e) => { if (e.key === 'Escape') cancel(); }}>
      <div className={styles.readout} aria-hidden="true">
        <time dateTime={date}>{date.slice(5).replace('-', '/')}</time>
        <span>{PORTFOLIO && (toMetricsLang(i18n.language) === 'zh' ? '累計 ' : 'MTD ')}{amount}</span>
      </div>
      {size && size.width > 0 && size.height > 0 && (
        <Preview.Provider value={selected}>
          <Plot {...size} points={points} />
        </Preview.Provider>
      )}
      <PlotSlider compact label={t('dashboard.monthCurve')} value={day - 1} max={end - 1} left={10} right={10}
        text={`${fmtFullDate(date, toMetricsLang(i18n.language))} · ${amount}`}
        onChange={(value) => {
          if (drag.current === null) onSelect(value + 1);
          else {
            drag.current = value + 1;
            onPreview(value + 1);
          }
        }} />
    </div>
  );
});
