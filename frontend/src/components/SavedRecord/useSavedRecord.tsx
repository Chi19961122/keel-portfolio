import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import { useUiStore } from '@/store/uiStore';
import styles from './SavedRecord.module.css';

interface RecordRef {
  id: string;
  accountId: string;
}

export interface SavedLocation {
  id?: string | null;
  edit: RefObject<HTMLButtonElement>;
  restoreButton: ReactNode;
}

interface Props<F> {
  saved: RecordRef | null;
  dismissSaved: () => void;
  title: string;
  detail: string;
  filters: F;
  cleared: F;
  change: (filters: F) => void;
  excluded: boolean;
  otherPage?: { number: number; filters: F };
  rows: RecordRef[];
  ready: boolean;
  controls: RefObject<HTMLElement>;
}

interface PreviousView<F> {
  saved: RecordRef;
  ids: string[];
  filters: F;
  shownIds: string[];
  shownFilters: F;
}

/** 只在成功寫入但目前看不到該筆時出現。使用者另選條件後，舊檢視就不再覆蓋新選擇。 */
export function useSavedRecord<F>({
  saved, dismissSaved, title, detail, filters, cleared, change, excluded, otherPage, rows, ready, controls,
}: Props<F>) {
  const { t } = useTranslation();
  const ids = useUiStore((s) => s.activeAccountIds);
  const select = useUiStore((s) => s.setActiveAccountIds);
  const [previous, setPrevious] = useState<PreviousView<F> | null>(null);
  const edit = useRef<HTMLButtonElement>(null);
  const receipt = useRef<HTMLDivElement>(null);
  const pending = useRef<'entry' | 'controls' | null>(null);

  const outside = !!saved && !ids.includes(saved.accountId);
  const review = previous && previous.saved === saved ? previous : null;
  const changed = review && (filters !== review.shownFilters || ids !== review.shownIds);
  const hidden = !!saved && (outside || excluded || !!otherPage);
  const missing = !!review && ready && !rows.some((row) => row.id === review.saved.id);

  useEffect(() => {
    if (!saved) {
      setPrevious(null);
    } else if (changed || (ready && !review && !hidden)) {
      dismissSaved();
    }
  }, [saved, changed, ready, review, hidden, dismissSaved]);

  useLayoutEffect(() => {
    if (!ready || changed) return;
    // 新增帳戶或清除篩選後，必須等完整清單載入才能確定排序後的頁碼。
    if (review && otherPage) {
      setPrevious({ ...review, shownFilters: otherPage.filters });
      change(otherPage.filters);
      return;
    }
    const target = pending.current === 'controls' ? controls.current
      : pending.current === 'entry' && !missing ? edit.current : receipt.current;
    if (!target) return;
    pending.current = null;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [saved, ready, review, missing, controls, changed, change, otherPage]);

  const reveal = () => {
    if (!saved) return;
    const shownIds = outside ? [...ids, saved.accountId] : ids;
    const shownFilters = excluded ? cleared : otherPage?.filters ?? filters;
    setPrevious({ saved, ids, filters, shownIds, shownFilters });
    pending.current = 'entry';
    if (outside) select(shownIds);
    if (shownFilters !== filters) change(shownFilters);
  };
  const restore = () => {
    if (review && !changed) {
      select(review.ids);
      change(review.filters);
    }
    pending.current = 'controls';
    dismissSaved();
  };
  const restoreButton = (
    <button type="button" className={styles.restore} data-restore aria-label={t('savedRecord.restore')} onClick={(e) => {
      e.stopPropagation();
      restore();
    }}><Icon name="undo" size={19} /></button>
  );
  const notice = saved && !changed && ((hidden && !review) || missing || !ready) && (
    <div className={styles.receipt} ref={receipt} tabIndex={-1}>
      <div role="status">
        <strong>{title}</strong>
        <span>{detail}</span>
        {!ready ? <span>{t('savedRecord.refreshOnly')}</span> : (
          <span>{missing ? t('savedRecord.notListed') : [
            outside && t('savedRecord.outside'), excluded && t('savedRecord.excluded'),
            otherPage && t('savedRecord.onPage', { page: otherPage.number }),
          ].filter(Boolean).join(' · ')}</span>
        )}
      </div>
      {review ? restoreButton : ready && (
        <button type="button" className={styles.restore} onClick={reveal}
          aria-label={otherPage ? t('savedRecord.goToPage', { page: otherPage.number })
            : t(outside ? excluded ? 'savedRecord.includeClear' : 'savedRecord.include' : 'savedRecord.reveal')}>
          <Icon name="target" size={20} />
        </button>
      )}
      <button type="button" aria-label={t('savedRecord.dismiss')} onClick={dismissSaved}><Icon name="close" /></button>
    </div>
  );
  return { notice, edit, restoreButton, id: changed ? null : review?.saved.id };
}
