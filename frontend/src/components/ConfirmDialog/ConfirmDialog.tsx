import type { IconName } from '@/components/Icon/Icon';
import { ActionButton } from '@/components/Icon/ActionButton';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/Modal/Modal';
import styles from './ConfirmDialog.module.css';

interface Props {
  open: boolean;
  title: string;
  /** 說明文字（危險操作的後果）。 */
  message: string;
  /** 確認鈕文字；未指定時用共用「確認」。 */
  confirmLabel?: string;
  confirmIcon?: IconName;
  cancelLabel?: string;
  busy?: boolean;
  /** 例如離線或對象異動時，只停用確認，仍可取消並離開。 */
  confirmDisabled?: boolean;
  details?: { label: string; value: ReactNode }[];
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

/** 破壞性操作的確認對話框（reuse 共用 Modal）。 */
export function ConfirmDialog({
  open, title, message, confirmLabel, confirmIcon = 'check', cancelLabel, busy = false, confirmDisabled, details, error, onConfirm, onCancel,
}: Props) {
  const { t } = useTranslation();
  return (
    <Modal open={open} onClose={() => { if (!busy) onCancel(); }} title={title} width={400}>
      <div className={styles.message}>{message}</div>
      {details && (
        <dl className={styles.details}>
          {details.map(({ label, value }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {error && <div role="alert" className={styles.error}>{error}</div>}
      <div className={styles.actions}>
        <ActionButton icon="undo" label={cancelLabel ?? t('common.cancel')} tone="soft"
          data-initial-focus disabled={busy} onClick={onCancel} />
        <ActionButton icon={confirmIcon} label={confirmLabel ?? t('common.confirm')} tone="destructive"
          disabled={confirmDisabled} busy={busy} onClick={onConfirm} />
      </div>
    </Modal>
  );
}
