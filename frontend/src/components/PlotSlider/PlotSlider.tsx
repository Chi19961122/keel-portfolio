import styles from './PlotSlider.module.css';

interface Props {
  label: string;
  text: string;
  value: number;
  max: number;
  onChange: (value: number) => void;
  left: number;
  right: number;
  bars?: boolean;
  compact?: boolean;
}

/** 圖本身就是原生滑桿的軌道。左右扣掉軸和外距，長條圖的首尾值落在長條中心。 */
export function PlotSlider({ label, text, value, max, onChange, left, right, bars, compact }: Props) {
  if (max < 1) return null;
  const plot = `100% - ${left + right}px`;
  return (
    <input className={styles.scrub} data-compact={compact || undefined} type="range" min={0} max={max} step={1} value={value}
      style={{ left, width: `calc(${plot})`, paddingInline: bars ? `calc((${plot}) / ${(max + 1) * 2})` : 0 }}
      aria-label={label} aria-valuetext={text} onChange={(event) => onChange(event.currentTarget.valueAsNumber)} />
  );
}
