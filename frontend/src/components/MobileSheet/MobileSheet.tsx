import type { ReactNode } from 'react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useDialogFocus } from '@/components/Modal/useDialogFocus';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/Icon/Icon';
import styles from './MobileSheet.module.css';

interface Props {
  open: boolean;
  /** 返回鈕（左上角箭頭）觸發，通常等同關閉。 */
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  /** 標題列右側動作（例如每日總結的 Save pill）。 */
  headerRight?: ReactNode;
  children: ReactNode;
}

/**
 * 手機全螢幕 sheet 外殼（照設計稿 08/09）：`fixed inset:0` 覆蓋全螢幕、
 * 標題列含左上返回箭頭＋標題（＋可選右側動作），內容區內部捲動。
 * Esc 關閉。桌面請改用共用 <see>Modal</see>。
 */
export function MobileSheet({ open, onClose, title, subtitle, headerRight, children }: Props) {
  const { t } = useTranslation();
  const titleId = useId();
  const subtitleId = useId();
  const panelRef = useDialogFocus(open, onClose);

  if (!open) return null;

  // portal 到 body:sheet 在元件樹裡位於 .app-content(有 -webkit-overflow-scrolling:touch
  // 的捲動容器)之內,iOS Safari 會讓其中的 position:fixed 失效、貼著容器排——
  // 全螢幕 sheet 因此被壓到 topbar 之下,導覽列蓋住 sheet 頂部且仍可點(手機實測回報)。
  // 桌面 Chrome 沒這個行為,所以自動化掃不到,只有真機會踩。
  return createPortal(
    <div ref={panelRef} className={styles.overlay} role="dialog" aria-modal="true" aria-labelledby={titleId}
      aria-describedby={subtitle != null ? subtitleId : undefined} tabIndex={-1}>
      <div className={styles.header}>
        <div className={styles.headerLeft}>
          <button type="button" className={styles.backBtn} onClick={onClose} aria-label={t('dayPage.back')}>
            <Icon name="chevronLeft" size={17} />
          </button>
          <div className={styles.titleWrap}>
            <div id={titleId} className={styles.title}>{title}</div>
            {subtitle != null && <div id={subtitleId} className={styles.subtitle}>{subtitle}</div>}
          </div>
        </div>
        {headerRight}
      </div>
      <div className={styles.body} data-sheet-scroll>{children}</div>
    </div>,
    document.body,
  );
}
