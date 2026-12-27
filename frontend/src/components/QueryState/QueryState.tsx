import { useTranslation } from 'react-i18next';
import type { LoadIssue } from '@/lib/loadIssue';
import { ActionButton } from '@/components/Icon/ActionButton';
import { Icon } from '@/components/Icon/Icon';
import styles from './QueryState.module.css';

/** 資料載入中的骨架狀態。 */
export function LoadingState() {
  const { t } = useTranslation();
  return (
    <div className={styles.wrap} role="status" aria-live="polite">
      <div className={styles.spinner} />
      <span className={styles.text}>{t('state.loading')}</span>
    </div>
  );
}

/** 整頁尚無可用結果時，離線等待不能顯示成零筆，也不提供無法執行的重試。 */
export function PageLoadState({ issue }: { issue: LoadIssue }) {
  if (issue.kind === 'loading') return <LoadingState />;
  if (issue.kind === 'error') return <ErrorState onRetry={issue.retry} />;
  return <div className={styles.wrap}><LoadNotice issue={issue} /></div>;
}

/** 查詢失敗的錯誤狀態（可重試）。 */
export function ErrorState({ onRetry, secondaryAction, message }: {
  message?: string;
  onRetry?: () => void;
  secondaryAction?: { icon: 'reload' | 'signOut'; label: string; onClick: () => void };
}) {
  const { t } = useTranslation();
  return (
    <div className={styles.wrap} role="alert">
      <Icon name="warning" size={22} />
      <span className={styles.text}>{message ?? t('state.error')}</span>
      <div className={styles.actions}>
        {onRetry && <ActionButton tone="primary" icon="retry" label={t('state.retry')} onClick={onRetry} />}
        {secondaryAction && (
          <ActionButton tone={onRetry ? 'soft' : 'primary'} icon={secondaryAction.icon}
            label={secondaryAction.label} onClick={secondaryAction.onClick} />
        )}
      </div>
    </div>
  );
}

/** 無資料的空狀態。 */
export function EmptyState({ message }: { message?: string }) {
  const { t } = useTranslation();
  return (
    <div className={styles.wrap}>
      <span className={styles.text}>{message ?? t('state.empty')}</span>
    </div>
  );
}

/** 留在原區塊重試，讓畫面其他部分（尤其編輯中的草稿）繼續可用。 */
export function LoadNotice({ issue }: { issue: LoadIssue }) {
  const { t, i18n } = useTranslation();
  const names = issue.names.join(i18n.language.startsWith('zh') ? '、' : ', ');
  return (
    <div className={styles.notice} role={issue.kind === 'error' ? 'alert' : 'status'}>
      <span>{t(`state.source_${issue.kind}`, { names })}</span>
      {issue.retry && (
        <ActionButton tone="soft" icon="retry" label={t('state.retry')} onClick={issue.retry} />
      )}
    </div>
  );
}
