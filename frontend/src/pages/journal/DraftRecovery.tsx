import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionButton } from '@/components/Icon/ActionButton';
import { LoadNotice } from '@/components/QueryState/QueryState';
import { ConfirmDialog } from '@/components/ConfirmDialog/ConfirmDialog';
import type { useDraftSave } from '@/features/journal/useDraftSave';
import { notesHtmlToText } from '@/lib/csv';
import { sanitizeNotes } from '@/lib/sanitizeNotes';
import styles from './DraftRecovery.module.css';

interface Props {
  draft: ReturnType<typeof useDraftSave>;
  notes: string;
  details: string[];
  onDiscard: () => void;
  onRetry?: () => void;
  onReload?: () => void;
  pausedSource?: string;
  compact?: boolean;
}

/** 支援富文字的剪貼簿保留截圖。純文字環境附上心情、檢討與圖片標記。 */
async function copyDraft(notes: string, details: string[]) {
  const text = [...details, notesHtmlToText(notes)].filter(Boolean).join('\n');
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    const context = document.createElement('div');
    context.textContent = details.join(' · ');
    const rich = context.outerHTML + sanitizeNotes(notes);
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([rich], { type: 'text/html' }),
      })]);
      return;
    } catch {
      // 部分瀏覽器僅允許純文字。
    }
  }
  await navigator.clipboard.writeText(text);
}

export function DraftRecovery({ draft, notes, details, onDiscard, onRetry, onReload, pausedSource, compact }: Props) {
  const { t } = useTranslation();
  const { recoveryRef } = draft;
  const [confirming, setConfirming] = useState(false);
  const [copy, setCopy] = useState<{ notes: string; context: string; status: 'copied' | 'copyFailed' } | null>(null);
  const context = JSON.stringify(details);
  const copyStatus = copy?.notes === notes && copy.context === context ? copy.status : null;

  if (pausedSource) return <LoadNotice issue={{ kind: 'paused', names: [pausedSource] }} />;
  if (onReload) return (
    <div className={styles.box} role="alert">
      {t('journal.loadFailedHint')}
      <ActionButton label={t('journal.retryLoad')} icon="retry" tone="primary" onClick={onReload} />
    </div>
  );

  const showActions = draft.status === 'error' || (draft.demo && draft.status === 'editing');
  if ((!draft.demo || compact) && !showActions) return null;
  return (
    <div ref={recoveryRef} className={styles.box}>
      {draft.demo && !compact && <div>{t('journal.practice')}</div>}
      {draft.status === 'error' && (
        <div className={styles.warning} role="alert">
          {draft.forbidden ? t('journal.saveForbidden') : draft.error ?? t('journal.saveFailedHint')}
        </div>
      )}
      {showActions && (
        <>
          <div className={styles.actions}>
            {!draft.demo && (
              <ActionButton icon="retry" tone="primary" label={t('journal.retrySave')}
                onClick={onRetry ?? (() => void draft.save())} />
            )}
            <ActionButton icon={copyStatus === 'copied' ? 'check' : 'copy'} label={t('journal.copyDraft')} onClick={() => {
              void copyDraft(notes, details).then(
                () => setCopy({ notes, context, status: 'copied' }),
                () => setCopy({ notes, context, status: 'copyFailed' }),
              );
            }} />
            <ActionButton icon="trash" tone="danger" label={t('journal.discardLeave')} onClick={() => setConfirming(true)} />
          </div>
          {copyStatus && <div role="status">{t('journal.' + copyStatus)}</div>}
          {copyStatus === 'copyFailed' && (
            <textarea readOnly value={[...details, notesHtmlToText(notes)].filter(Boolean).join('\n')}
              aria-label={t('journal.copyDraft')} onFocus={(event) => event.currentTarget.select()} />
          )}
          <ConfirmDialog open={confirming} title={t('journal.discardTitle')} message={t('journal.discardHint')}
            confirmIcon="trash" confirmLabel={t('journal.discard')} onCancel={() => setConfirming(false)}
            onConfirm={() => { draft.discard(); setConfirming(false); onDiscard(); }} />
        </>
      )}
    </div>
  );
}
