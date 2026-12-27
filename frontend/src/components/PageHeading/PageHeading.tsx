import { SolIndex } from '@/components/SolDial/SolIndex';
import type { TabKey } from '@/store/uiStore';
import type { ReactNode } from 'react';
import styles from './PageHeading.module.css';

interface Props {
  title: string;
  className?: string;
  scene: Exclude<TabKey, 'dashboard'>;
  detail?: ReactNode;
  children?: ReactNode;
}

/** 同一組七摺扇面提示目前章節。 */
export function PageHeading({ title, scene, detail, children, className }: Props) {
  return (
    <div className={`${styles.heading} ${className ?? ''}`}>
      <SolIndex page={scene} className={styles.scene} />
      <div className={styles.text}>
        <h1>{title}</h1>
        {detail && <div className={styles.detail}>{detail}</div>}
      </div>
      {children}
    </div>
  );
}
