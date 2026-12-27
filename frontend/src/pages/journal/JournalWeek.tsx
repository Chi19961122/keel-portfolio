import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionButton } from '@/components/Icon/ActionButton';
import { Icon } from '@/components/Icon/Icon';
import { useMonthSwipe } from '@/features/calendar/useMonthSwipe';
import { toMetricsLang } from '@/i18n';
import { fmtFullDate, fmtMonthYear } from '@/lib/format';
import { parseISODate, toISODate } from '@/lib/today';
import styles from './JournalFeedPage.module.css';

interface Props {
  date: string;
  toggleRef: React.RefObject<HTMLButtonElement>;
  today: string;
  entries: ReadonlyMap<string, number>;
  onChoose: (date: string, trigger: HTMLButtonElement) => void;
  onExpand: (anchor: string) => void;
}

/** 翻週只看日期，點選後才換正在寫的那一頁。以本地日曆推進，跨夏令時間也不漏日。 */
export function JournalWeek({ date, today, toggleRef, entries, onChoose, onExpand }: Props) {
  const { t, i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  const [view, setView] = useState<{ from: string; anchor: string }>();
  const anchor = view?.from === date ? view.anchor : date;
  const pivot = parseISODate(anchor);
  const weekday = lang === 'zh' ? '日一二三四五六' : 'SMTWTFS';
  const dayAt = (i: number) => {
    const day = new Date(pivot);
    day.setDate(pivot.getDate() - pivot.getDay() + i);
    return toISODate(day);
  };
  const turn = (delta: -1 | 1) => {
    const next = dayAt(delta === 1 ? 7 : -1);
    if (next.length === 10) setView({ from: date, anchor: next });
  };
  const swipe = useMonthSwipe(turn);
  const month = lang === 'zh' ? anchor.slice(0, 7).replace('-', ' / ')
    : fmtMonthYear(pivot.getFullYear(), pivot.getMonth(), lang);

  return (
    <div className={styles.week}>
      <div className={styles.calHead}>
        <button ref={toggleRef} type="button" className={styles.expand} aria-label={t('journal.showCalendar')}
          aria-description={month} aria-expanded="false" onClick={() => onExpand(anchor)}>
          <time dateTime={anchor.slice(0, 7)} aria-live="polite">{month}</time>
          <Icon name="chevronDown" size={15} />
        </button>
        <div className={styles.calNav}>
          <ActionButton size="sm" icon="target" label={t('calendar.today')}
            onClick={(event) => { setView(undefined); onChoose(today, event.currentTarget); }} />
          <ActionButton size="sm" icon="chevronLeft" label={t('reports.prevWeek')}
            disabled={dayAt(-1).length !== 10} onClick={() => turn(-1)} />
          <ActionButton size="sm" icon="chevronRight" label={t('reports.nextWeek')}
            disabled={dayAt(7).length !== 10} onClick={() => turn(1)} />
        </div>
      </div>
      <div className={styles.weekGrid} {...swipe}>
        {Array.from(weekday, (letter, i) => {
          const iso = dayAt(i);
          if (iso.length !== 10) return <span key={i} />;
          const recorded = entries.has(iso);
          return (
            <button type="button" key={iso} aria-label={fmtFullDate(iso, lang)}
              aria-pressed={iso === date} aria-current={iso === today ? 'date' : undefined}
              aria-description={recorded ? t('journal.saved') : undefined}
              data-return-focus={`day-${iso}`} data-recorded={recorded || undefined}
              onClick={(event) => onChoose(iso, event.currentTarget)}>
              <span>{letter}</span>
              <time dateTime={iso}>{Number(iso.slice(8))}</time>
            </button>
          );
        })}
      </div>
    </div>
  );
}
