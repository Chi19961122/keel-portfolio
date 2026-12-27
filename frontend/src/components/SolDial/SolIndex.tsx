import { useId } from 'react';
import type { TabKey } from '@/store/uiStore';
import styles from './SolIndex.module.css';

import { TAB_KEYS as sections } from '@/lib/route';

/** 摺紙扇面隨主選單換頁。光面與暗面獨立著色，放大仍是向量。 */
export function SolIndex({ page, className }: { page: TabKey; className?: string }) {
  const id = useId();
  return (
    <svg className={`${styles.index} ${className ?? ''}`} viewBox="0 0 88 68" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="var(--paper-light)" />
          <stop offset=".64" stopColor="var(--paper-mid)" />
          <stop offset="1" stopColor="var(--paper-shadow)" />
        </linearGradient>
      </defs>
      {sections.map((section, i) => {
        const selected = section === page;
        const x = selected ? 6.7 : 5.7;
        const y = selected ? -52 : -44;
        return (
          <g key={section} transform={`translate(44 55) rotate(${(i - (sections.length - 1) / 2) * 15})`}>
            <path fill={selected ? 'var(--sun)' : `url(#${id})`} d={`M-${x} ${y}H${x}L2.9 -22h-5.8Z`} />
            <path fill="var(--paper-crease)" d={`M-${x} ${y}H-1L-.4 -22h-2.5Z`} />
            <path stroke="var(--paper-lip)" strokeWidth=".8" d={`M-1 ${y}L-.4 -22`} />
          </g>
        );
      })}
    </svg>
  );
}
