import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Icon, type IconName } from './Icon';
import styles from './ActionButton.module.css';

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title' | 'children' | 'aria-label'> & {
  icon: IconName;
  label: string;
  tone?: 'plain' | 'soft' | 'primary' | 'danger' | 'destructive';
  size?: 'sm' | 'md' | 'lg';
  busy?: boolean;
  count?: number;
};

/** 原生按鈕保留表單、鍵盤、焦點還原與讀屏名稱。計數只用於已套用的條件或勾選數。 */
export const ActionButton = forwardRef<HTMLButtonElement, Props>(function ActionButton(
  { label, icon, className, tone = 'plain', size = 'md', type = 'button', busy, disabled, count, ...props }, ref,
) {
  return (
    <button {...props} ref={ref} type={type} aria-label={label} aria-busy={busy}
      disabled={disabled || busy} data-tone={tone} data-size={size}
      className={`${styles.action} ${className ?? ''}`}>
      <Icon name={busy ? 'spinner' : icon} size={size === 'sm' ? 18 : size === 'md' ? 21 : 25} />
      {!!count && <span aria-hidden="true">{count}</span>}
    </button>
  );
});
