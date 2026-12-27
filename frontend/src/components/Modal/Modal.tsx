import type { ReactNode } from 'react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/Icon/Icon';
import { useDialogFocus } from './useDialogFocus';
import { SheetPull } from './SheetPull';
import styles from './Modal.module.css';

interface Props {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  stickyFooter?: boolean;
  pending?: boolean;
  width?: number;
}

/**
 * 彈窗（Modal）。遮罩點擊 / Esc 關閉；開啟時將焦點鎖在面板內（focus trap），
 * 關閉後把焦點還給開啟前的元素。對應 DESIGN_GUIDELINES 第 5 節。
 */
export function Modal({ open, onClose, title, subtitle, children, footer, stickyFooter, pending, width = 460 }: Props) {
  const { t } = useTranslation();
  const titleId = useId();
  const subtitleId = useId();
  const panelRef = useDialogFocus(open, onClose);

  if (!open) return null;

  // portal 到 body:Modal 可能被開在 .app-content(-webkit-overflow-scrolling:touch
  // 捲動容器)甚至 MobileSheet 之內,iOS Safari 會讓其中的 position:fixed 失效——
  // 「平台與帳戶」sheet 裡按刪除,ConfirmDialog 其實有開、但被壓在 sheet 後面看不到
  // (使用者 iPhone 實測「沒辦法刪除」的真相)。桌面 Chrome 無此行為。
  // 層級約定:Topbar(45) < sheet / Modal(50) < Dropdown 選單(60) < Toast(70)。
  return createPortal(
    <div className={styles.overlay} data-modal-overlay onMouseDown={(e) => {
      if (!e.defaultPrevented) onClose();
    }}>
      <div
        ref={panelRef}
        data-pending={pending || undefined}
        className={styles.panel}
        style={{ width }}
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        tabIndex={-1}
      >
        <SheetPull onDismiss={onClose} />
        <div className={styles.header}>
          <div>
            <div id={titleId} className={styles.title}>{title}</div>
            {subtitle && <div id={subtitleId} className={styles.subtitle}>{subtitle}</div>}
          </div>
          <button type="button" className={styles.close} onClick={onClose} aria-label={t('errorBoundary.close')}>
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className={styles.body}>{children}</div>
        {footer && <div className={`${styles.footer} ${stickyFooter ? styles.stickyFooter : ''}`}>{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
