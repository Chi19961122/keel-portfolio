import { Icon, type IconName } from '@/components/Icon/Icon';
import styles from './SegmentedControl.module.css';

export interface SegmentOption<T extends string> {
  key: T;
  label: string;
  icon?: IconName;
  mark?: string;
}

interface Props<T extends string> {
  options: SegmentOption<T>[];
  label?: string;
  value: T;
  onChange: (key: T) => void;
  size?: 'sm' | 'md';
  showLabels?: boolean;
}

/** 分頁 / 切換膠囊（Segmented）。對應 DESIGN_GUIDELINES 第 5 節。 */
export function SegmentedControl<T extends string>({ options, value, onChange, label, size = 'md', showLabels = false }: Props<T>) {
  return (
    <div role={label ? 'group' : undefined} aria-label={label} className={`${styles.group} ${size === 'sm' ? styles.sm : ''}`}>
      {options.map((opt) => (
        <button
          key={opt.key}
          type="button"
          className={`${styles.item} ${value === opt.key ? styles.active : ''}`}
          aria-label={opt.label}
          aria-pressed={value === opt.key}
          onClick={() => onChange(opt.key)}
        >
          {opt.icon ? <Icon name={opt.icon} size={showLabels ? 17 : size === 'sm' ? 18 : 22} /> : opt.mark ?? opt.label}
          {opt.icon && showLabels && <span>{opt.label}</span>}
        </button>
      ))}
    </div>
  );
}
