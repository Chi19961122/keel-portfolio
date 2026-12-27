import styles from './SolAmount.module.css';

/** 只排版，不換算、捨入或補位。傳入的完整文字也是讀屏和選取複製的內容。 */
export function SolAmount({ text }: { text: string }) {
  const parts = /^([+-]?(?:NT)?\$)([\d,]+)(\.\d+)?$/.exec(text);
  if (!parts) return <>{text}</>;
  return (
    <span className={styles.amount}>
      <small>{parts[1]}</small>{parts[2]}{parts[3] && <small>{parts[3]}</small>}
    </span>
  );
}
