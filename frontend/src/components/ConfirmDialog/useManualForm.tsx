import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from './ConfirmDialog';

// 重新選取相同的多選值會建立新陣列。依值逐項比對，保留順序對主次策略的意義。
function unchanged(current: unknown, initial: unknown) {
  if (current === initial) return true;
  return Array.isArray(current) && Array.isArray(initial) && current.length === initial.length &&
    current.every((value, index) => value === initial[index]);
}

/**
 * 手動儲存表單每次開啟時只取一次預設值。欄位用不可變更新，比對初值即可辨識還原。
 * 瀏覽器的數字與時間欄可能把半截輸入讀成空字串，需要一併考慮 badInput。
 * 草稿只存在表單內，不寫入瀏覽器儲存區。儲存或刪除成功可直接關閉。
 */
export function useManualForm<T extends object>(initialize: () => T, badInput = false) {
  const { t } = useTranslation();
  const [initial] = useState(initialize);
  const [draft, setDraft] = useState(initial);
  const [pending, setPending] = useState<{ leave: () => void } | null>(null);
  const dirty = badInput || (Object.keys(initial) as (keyof T)[]).some((key) => !unchanged(draft[key], initial[key]));

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function change(values: Partial<T>) {
    setDraft((current) => ({ ...current, ...values }));
  }

  function requestExit(leave: () => void) {
    if (dirty) setPending({ leave });
    else leave();
  }

  const confirmation = pending && (
    <ConfirmDialog
      open
      title={t('journal.discardTitle')}
      message={t('journal.discardHint')}
      cancelLabel={t('common.keepEditing')}
      confirmIcon="trash" confirmLabel={t('journal.discard')}
      onCancel={() => setPending(null)}
      onConfirm={() => {
        setPending(null);
        pending.leave();
      }}
    />
  );

  return { draft, change, requestExit, confirmation };
}
