import type { CSSProperties } from 'react';
import { foldShare } from '@/lib/solControls';
import styles from './FoldScale.module.css';

interface Props {
  value: number;
  maximum: number;
  active?: boolean;
  vertical?: boolean;
}

/** 等寬摺紙刻度。旁邊的數字永遠保留原始單位，這裡只表達線性比例。 */
export function FoldScale({ value, maximum, active, vertical }: Props) {
  const share = foldShare(value, maximum);
  return (
    <span aria-hidden="true" className={styles.ruler} data-vertical={vertical || undefined}
      data-active={active || undefined} data-value={share > 0 || undefined}
      style={{ '--extent': `${share * 100}%` } as CSSProperties}>
      <span />
    </span>
  );
}
