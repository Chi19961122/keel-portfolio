import styles from './BrandLogo.module.css';

/** 以四張漸次轉向的摺紙連結字標與日輪，最後一片標示選取日。 */
export function BrandLogo({ vertical = false }: { vertical?: boolean }) {
  return (
    <div className={vertical ? styles.vertical : styles.horizontal}>
      <svg className={styles.icon} viewBox="0 0 44 40" aria-hidden="true" focusable="false">
        <path fill="currentColor" d="M2 36V8l7-3v31zm10 0V3l7-2v35zm10 0 1-32 8 3-5 29z" />
        <path fill="var(--sun)" d="m29 36 5-25 8 5-10 20Z" />
      </svg>
      <span className={styles.word}>Keel</span>
    </div>
  );
}
