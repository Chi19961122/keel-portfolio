import { useId, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { deferredView } from '@/app/deferredView';
import { useChartMount } from '@/features/kpi/useChartMount';
import { Icon } from '@/components/Icon/Icon';
import { PlotSlider } from '@/components/PlotSlider/PlotSlider';
import { StatMark } from '@/components/StatMark/StatMark';
import { fmtMoneyExact } from '@/lib/format';
import styles from './Reports.module.css';

const BarPlot = deferredView('BarPlot', () => import('./BarPlot').then(m => m.BarPlot));

export interface BarDatum {
  label: string;
  value: number | null;
  color: string;
  display: string;
  action?: { label: string; name: string; count: number; run: () => void };
}

// 每個月的可按範圍獨立於圖形高度。零損益仍可進入當月，極小值也不需放大。
function monthKey(event: KeyboardEvent<HTMLDivElement>) {
  if (event.ctrlKey || event.altKey || event.metaKey || event.nativeEvent.isComposing) return;
  const keys = Array.from(event.currentTarget.querySelectorAll('button'));
  const i = keys.findIndex(b => b === event.target);
  if (i === -1) return;
  const next = {
    ArrowLeft: Math.max(0, i - 1), ArrowRight: Math.min(keys.length - 1, i + 1),
    Home: 0, End: keys.length - 1,
  }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  keys[next].focus({ preventScroll: true });
}

export function BarBlock({ label, data, yFmt, yWidth = 34, percent, note, showAllLabels, tableLabel }: {
  label: string;
  data: BarDatum[];
  yFmt?: (v: number) => string;
  yWidth?: number;
  percent?: boolean;
  note?: string;
  showAllLabels?: boolean;
  tableLabel?: string;
}) {
  const { t } = useTranslation();
  const [position, setPosition] = useState<number | null>(null);
  const id = useId().replace(/:/g, '');
  const ready = useChartMount(!data.length, false);
  const month = data.some((d) => d.action);
  const axisWidth = percent ? 42 : yWidth;
  const index = position !== null && data[position] ? position : month ? data.length - 1 : 0;
  const item = data[index];
  if (!item) return <div className={styles.chartEmpty}>{t('reports.noSample')}</div>;
  const selected = item.action?.label ?? item.label;
  return (
    <>
      <div className={styles.chart} data-months={month || undefined} style={{
        [`--bar-opacity-${index}`]: 1,
        [`--bar-ink-${index}`]: percent ? `url(#${id}-paper-focus)` : undefined,
      }}>
        {month && (
          <div className={styles.monthKeys} role="group" aria-label={label} onKeyDown={monthKey}
            style={{ left: axisWidth + 4 }}>
            {data.map((d, i) => d.action && (
              <button type="button" key={d.label} tabIndex={index === i ? 0 : -1}
                aria-label={d.action.label} aria-description={`${d.action.name} · ${d.display}`}
                onFocus={() => setPosition(i)} onMouseEnter={() => setPosition(i)} onClick={d.action.run} />
            ))}
          </div>
        )}
        <div className={styles.indicator} aria-hidden="true" style={{ left: axisWidth + 4 }}>
          <i style={{ left: `${(index + 0.5) / data.length * 100}%` }} />
        </div>
        {ready && <BarPlot id={id} data={data} month={month} axisWidth={axisWidth} percent={percent}
          showAllLabels={showAllLabels} yFmt={yFmt} setPosition={setPosition} />}
        {!month && <PlotSlider bars left={axisWidth + 4} right={4} value={index} max={data.length - 1}
          label={label} text={`${selected} · ${item.display}`} onChange={setPosition} />}
      </div>
      <details className={styles.data}>
        <summary aria-label={tableLabel ?? t('reports.chartTable')} aria-description={`${selected} · ${item.display}`}>
          <span>{selected}</span>
          <span className={styles.mono}>
            {item.action && item.value != null ? (
              <>
                <StatMark icon="trades" label={t('kpi.subTrades', { count: item.action.count })}>{item.action.count}</StatMark>
                {' · '}{fmtMoneyExact(item.value)}
              </>
            ) : item.display}
          </span>
          <Icon name="list" size={18} />
          <Icon name="chevronDown" size={14} />
        </summary>
        {note && <p>{note}</p>}
        {month ? (
          data.map((d) => d.action && (
            <button key={d.label} type="button" className={styles.monthRow}
              onClick={d.action.run} aria-label={`${d.action.name} · ${d.display}`}>
              <span>{d.action.label}</span>
              <span className={styles.mono}>{d.display} <Icon name="chevronRight" size={14} /></span>
            </button>
          ))
        ) : (
          <dl>
            {data.map((d) => (
              <div key={d.label}>
                <dt>{d.label}</dt>
                <dd>{d.display}</dd>
              </div>
            ))}
          </dl>
        )}
      </details>
    </>
  );
}
