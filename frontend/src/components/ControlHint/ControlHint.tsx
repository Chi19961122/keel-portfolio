import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { bindControlHints } from './bindControlHints';
import styles from './ControlHint.module.css';

/** 只保留一個不參與排版的名稱提示。事件委派涵蓋登入、各頁和掛到 body 的表單。 */
export function ControlHint() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => bindControlHints(document.documentElement, ref.current!), []);
  return createPortal(<div ref={ref} role="tooltip" className={styles.hint} hidden />, document.body);
}
