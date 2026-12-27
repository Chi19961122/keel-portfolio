import { MonthChoices } from './MonthChoices';
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import { useDialogFocus } from '@/components/Modal/useDialogFocus';
import { toMetricsLang } from '@/i18n';
import { buildMonthGrid, moveCalendarDate, WEEKDAYS_EN } from '@/lib/dateRange';
import { fmtFullDate, fmtMonthYear } from '@/lib/format';
import { parseISODate } from '@/lib/today';
import { useLocalDate } from '@/lib/useLocalDate';
import { useFloatingOutsideClick } from '@/lib/useFloatingOutsideClick';
import { useFloatingPosition } from '@/lib/useFloatingPosition';
import styles from './DatePopover.module.css';

interface Props {
  id: string;
  label: string;
  triggerRef: RefObject<HTMLDivElement | null>;
  from: string;
  to?: string;
  onPick: (iso: string) => void;
  onClose: () => void;
  caption?: ReactNode;
  children: ReactNode;
}

const WEEKDAYS_ZH = ['日', '一', '二', '三', '四', '五', '六'];

/** 單日和日期範圍共用。游標僅改變焦點，確認選取後才寫入表單或暫存區間。 */
export function DatePopover({ id, label, triggerRef, from, to, onPick, onClose, caption, children }: Props) {
  const { t, i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  const today = useLocalDate();
  const [cursor, setCursor] = useState(from || to || today);
  const [browsing, setBrowsing] = useState<number | null>(null);
  const dayRef = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);
  const pos = useFloatingPosition(triggerRef, true, caption ? 430 : 366, 292);
  const panelRef = useDialogFocus(!!pos, onClose);
  useFloatingOutsideClick([triggerRef, panelRef], true, onClose);
  const date = parseISODate(cursor);
  const year = date.getFullYear();
  const month = date.getMonth();
  const monthLabel = fmtMonthYear(year, month, lang);

  useLayoutEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    dayRef.current?.focus();
  }, [cursor, browsing]);

  const shift = (key: 'PageUp' | 'PageDown') => {
    if (browsing !== null) setBrowsing(browsing + (key === 'PageUp' ? -1 : 1));
    else setCursor(moveCalendarDate(cursor, key) ?? cursor);
  };
  const chooseMonth = (key: string) => {
    const [y, m] = key.split('-').map(Number);
    const day = Math.min(date.getDate(), new Date(y, m, 0).getDate());
    moveFocus.current = true;
    setCursor(key + '-' + String(day).padStart(2, '0'));
    setBrowsing(null);
  };
  const onDayKey = (event: React.KeyboardEvent<HTMLButtonElement>, iso: string) => {
    if (event.altKey || event.metaKey || event.ctrlKey || event.nativeEvent.isComposing) return;
    const next = moveCalendarDate(iso, event.key, event.shiftKey);
    if (next === null) return;
    event.preventDefault();
    if (cursor === next) return;
    moveFocus.current = true;
    setCursor(next);
  };

  if (!pos) return null;
  const rangeEnd = to || from;
  return createPortal(
    <div
      id={id}
      ref={panelRef}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      className={styles.panel}
      style={{ left: pos.left, width: pos.width, maxHeight: pos.maxHeight, top: pos.top, bottom: pos.bottom }}
    >
      <div className={styles.header}>
        <button type="button" className={styles.nav} onClick={() => shift('PageUp')}
          disabled={browsing === 1000 || (browsing === null && cursor.startsWith('1000-01'))}
          aria-label={t(browsing !== null ? 'sol.prevYear' : 'calendar.prevMonth')}>
          <Icon name="chevronLeft" size={15} />
        </button>
        <button type="button" className={styles.month} aria-label={t('sol.period')}
          aria-description={String(browsing ?? monthLabel)} aria-expanded={browsing !== null}
          onClick={() => setBrowsing(browsing === null ? year : null)}>
          <span aria-live="polite">{browsing ?? monthLabel}</span><Icon name="chevronDown" size={14} />
        </button>
        <button type="button" className={styles.nav} onClick={() => shift('PageDown')}
          disabled={browsing === 9999 || (browsing === null && cursor.startsWith('9999-12'))}
          aria-label={t(browsing !== null ? 'sol.nextYear' : 'calendar.nextMonth')}>
          <Icon name="chevronRight" size={15} />
        </button>
      </div>
      {browsing !== null ? (
        <div className={styles.months}>
          <MonthChoices year={browsing} month={cursor.slice(0, 7)} onPick={chooseMonth} />
        </div>
      ) : (
        <div className={styles.grid} role="group" aria-label={monthLabel}>
          {(lang === 'zh' ? WEEKDAYS_ZH : WEEKDAYS_EN).map((weekday, index) => (
            <span key={index} aria-hidden="true" className={styles.weekday}>{weekday}</span>
          ))}
          {buildMonthGrid(year, month).map(({ iso, dayNum }, index) => {
            if (!iso) return <span key={index} aria-hidden="true" />;
            const end = iso === from || iso === rangeEnd;
            const selected = end || (!!from && iso > from && iso < rangeEnd);
            return (
              <button
                key={iso}
                type="button"
                ref={iso === cursor ? dayRef : undefined}
                data-initial-focus={iso === cursor ? true : undefined}
                tabIndex={iso === cursor ? 0 : -1}
                className={`${styles.day} ${end ? styles.end : selected ? styles.selected : ''}`}
                aria-label={fmtFullDate(iso, lang)}
                aria-current={iso === today ? 'date' : undefined}
                aria-pressed={selected}
                onKeyDown={(event) => onDayKey(event, iso)}
                onClick={() => {
                  setCursor(iso);
                  onPick(iso);
                }}
              >
                {dayNum}
              </button>
            );
          })}
        </div>
      )}
      {caption && <div role="status" className={styles.caption}>{caption}</div>}
      <div className={styles.footer}>{children}</div>
    </div>,
    document.body,
  );
}
