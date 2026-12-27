import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import styles from './Pager.module.css';

interface Props {
  page: number;
  last: number;
  start: number;
  end: number;
  total: number;
  onPage: (page: number) => void;
  announce?: boolean;
}

/** 清單和明細共用。頁碼從 0 開始，顯示範圍採半開區間，支援按日分頁的可變篇數。 */
export function Pager({ page, last, start, end, total, onPage, announce = true }: Props) {
  const { t } = useTranslation();
  if (last < 1) return null;
  const edgeButtons = last > 1;
  return (
    <div className={styles.pager}>
      {edgeButtons && (
        <button type="button" aria-label={t('tradelog.firstPage')} aria-disabled={!page}
          onClick={() => page > 0 && onPage(0)}>
          <Icon name="chevronLeft" /><Icon name="chevronLeft" />
        </button>
      )}
      <button type="button" aria-label={t('tradelog.prevPage')} aria-disabled={!page}
        onClick={() => page > 0 && onPage(page - 1)}>
        <Icon name="chevronLeft" />
      </button>
      <span aria-live={announce ? 'polite' : 'off'} aria-atomic="true">{start + 1}–{end} / {total}</span>
      <button type="button" aria-label={t('tradelog.nextPage')} aria-disabled={page === last}
        onClick={() => page < last && onPage(page + 1)}>
        <Icon name="chevronRight" />
      </button>
      {edgeButtons && (
        <button type="button" aria-label={t('tradelog.lastPage')} aria-disabled={page === last}
          onClick={() => page < last && onPage(last)}>
          <Icon name="chevronRight" /><Icon name="chevronRight" />
        </button>
      )}
    </div>
  );
}
