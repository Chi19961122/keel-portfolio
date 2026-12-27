import { useId } from 'react';
import { createPortal } from 'react-dom';
import { ActionButton } from '@/components/Icon/ActionButton';
import { useDialogFocus } from '@/components/Modal/useDialogFocus';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import styles from './ErrorBoundary.module.css';

interface Props {
  /** 'page' 整頁級（大留白置中，無遮罩）；'overlay' 浮層級（modal 專用，自帶遮罩＋卡片）；'section' 頁面內嵌區塊級（緊湊）。 */
  variant: 'page' | 'overlay' | 'section';
  onRetry: () => void;
  /** 「離開」動作：page 級由呼叫端傳入重新整理頁面，overlay/section 級傳入關閉該浮層。未提供則不顯示。 */
  onLeave?: () => void;
}

/**
 * ErrorBoundary 攔到例外時顯示的使用者可見畫面。
 * 刻意不顯示任何技術錯誤訊息或 stack trace——那對使用者無意義，且可能洩漏內部結構。
 * 真正的錯誤內容只進 console（見 ErrorBoundary.componentDidCatch）。
 */
export function ErrorFallback({ variant, onRetry, onLeave }: Props) {
  const { t } = useTranslation();
  const leaveLabel = variant === 'page' ? t('errorBoundary.reload') : t('errorBoundary.close');

  // 原對話框卸載後由這一層接管焦點與 Esc。
  const titleId = useId();
  const messageId = useId();
  const panelRef = useDialogFocus(variant === 'overlay', () => onLeave?.());

  const body = (
    <>
      <Icon name="warning" size={variant === 'page' ? 22 : 16} className={styles.icon} />
      <div id={titleId} className={styles.title}>{t('errorBoundary.title')}</div>
      <div id={messageId} className={styles.message}>{t('errorBoundary.message')}</div>
      <div className={styles.actions}>
        <ActionButton tone="primary" icon="retry" label={t('errorBoundary.retry')} onClick={onRetry} />
        {onLeave && (
          <ActionButton icon={variant === 'page' ? 'reload' : 'close'} label={leaveLabel} onClick={onLeave} />
        )}
      </div>
    </>
  );

  // overlay：原本 modal 自己的遮罩／卡片外殼隨錯誤子樹一起被拆掉，
  // fallback 自己補一層遮罩＋卡片，讓「這是一個壞掉的浮層」在視覺上仍然成立。
  if (variant === 'overlay') {
    return createPortal(
      <div className={styles.overlayBackdrop} onMouseDown={onLeave}>
        <div ref={panelRef} className={styles.overlayPanel} role="alertdialog" aria-modal="true"
          aria-labelledby={titleId} aria-describedby={messageId} tabIndex={-1}
          onMouseDown={(e) => e.stopPropagation()}>
          {body}
        </div>
      </div>,
      document.body,
    );
  }

  return (
    <div className={variant === 'page' ? styles.pageWrap : styles.sectionWrap} role="alert">
      {body}
    </div>
  );
}
