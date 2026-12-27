import type { ReactNode } from 'react';
import { Icon, type IconName } from '@/components/Icon/Icon';
import styles from './StatMark.module.css';

interface Props {
  icon: IconName;
  label: string;
  children?: ReactNode;
}

/** 可見數值跟著圖形。完整讀法包含數量時，讀屏只唸一次。 */
export function StatMark({ icon, label, children }: Props) {
  if (children == null) {
    return <span className={styles.mark} role="img" aria-label={label}><Icon name={icon} size={16} /></span>;
  }
  return (
    <span className={styles.mark} data-hint={label}>
      <Icon name={icon} size={16} />
      <span className="sr-only">{label}</span>
      <span aria-hidden="true">{children}</span>
    </span>
  );
}
