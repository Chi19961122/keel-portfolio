import { StatMark } from '@/components/StatMark/StatMark';
import { useMemo, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useUiStore } from '@/store/uiStore';
import { useCalendarNavigation } from '@/features/calendar/useCalendarNavigation';
import { useMonthSwipe } from '@/features/calendar/useMonthSwipe';
import { useDailySummaries } from '@/features/journal/useDailySummaries';
import { pnlTone } from '@/lib/outcomes';
import { fmtCompactMoney, fmtFullDate, fmtMoneyExact } from '@/lib/format';
import { toMetricsLang } from '@/i18n';
import type { CalendarCell, buildCalendar } from '@/lib/metrics';
import styles from './CalendarBlock.module.css';

interface Props {
  calendar: ReturnType<typeof buildCalendar>;
  onDayClick: (date: string, cell: CalendarCell, event: MouseEvent<HTMLButtonElement>) => void;
  selected: number | null;
  onTurn: (delta: -1 | 1) => void;
}

const weekdays = {
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  zh: ['日', '一', '二', '三', '四', '五', '六'],
};

/** 七天與週結算共用同一份日格和焦點，手機在下方另列週結算。 */
export function CalendarBlock({ calendar, onDayClick, selected, onTurn }: Props) {
  const { t, i18n } = useTranslation();
  const { weeks, year, monthIdx, summary } = calendar;
  const nav = useCalendarNavigation(year, monthIdx, selected);
  const swipe = useMonthSwipe(onTurn);
  const showCents = useUiStore((s) => s.showCents);
  const lang = toMetricsLang(i18n.language);
  const { data: entries } = useDailySummaries();
  const marked = useMemo(() => new Set(entries?.map((entry) => entry.entryDate)), [entries]);

  return (
    <div className={styles.grid} {...nav.grid} {...swipe}>
      {weekdays[lang].map((day) => (
        <div key={day} className={styles.weekdayLabel}>{day}</div>
      ))}
      <div className={styles.weekLabel}><StatMark icon="sum" label={t('calendar.weeklyPnl')} /></div>
      {weeks.map((week, wi) => (
        <div key={wi} className={styles.weekRow}>
          {week.cells.map((cell, ci) => {
            const day = cell.day;
            if (!day) return <span key={ci} aria-hidden="true" />;
            const date = `${summary.month}-${String(day).padStart(2, '0')}`;
            return (
              <button key={date} type="button" {...nav.day(day)} className={styles.cell}
                data-return-focus={date} data-tone={cell.pnl === null ? undefined : pnlTone(cell.pnl)}
                aria-pressed={day === selected}
                aria-label={cell.hasData ? t('dashboard.dayCellAria', {
                  day, pnl: fmtMoneyExact(cell.pnl ?? 0), winRate: Math.round(cell.wins / cell.tradesCount * 100),
                  count: cell.tradesCount,
                }) : t('dayPage.emptyDayAria', { day })}
                aria-description={[fmtFullDate(date, lang), marked.has(date) ? t('journal.dailyTitle') : ''].filter(Boolean).join(' · ')}
                onClick={(event) => onDayClick(date, cell, event)}>
                <span className={styles.dayNum}>{day}</span>
                {cell.pnl !== null && (
                  <>
                    <CalendarAmount value={cell.pnl} showCents={showCents || day === selected} />
                    <span className={styles.cellSub}>
                      {Math.round(cell.wins / cell.tradesCount * 100)}% · {cell.tradesCount}
                    </span>
                  </>
                )}
                {marked.has(date) && <i aria-hidden="true" />}
              </button>
            );
          })}
          <div className={styles.statCell} data-tone={week.stat.hasData ? pnlTone(week.stat.pnl) : undefined}>
            <span className={styles.statLabel}>W{wi + 1}</span>
            {week.stat.hasData ? (
              <>
                <CalendarAmount value={week.stat.pnl} showCents={showCents} />
                <span className={styles.cellSub}>{week.stat.winRate}% · {week.stat.tradesCount}</span>
              </>
            ) : '—'}
          </div>
        </div>
      ))}
    </div>
  );
}

function CalendarAmount({ value, showCents }: { value: number; showCents: boolean }) {
  const exact = fmtMoneyExact(value);
  return (
    <span className={styles.amount} data-long={exact.length > 11 || undefined} aria-label={exact}>
      <span>{exact}</span>
      <span aria-hidden="true">{fmtCompactMoney(value, showCents)}</span>
    </span>
  );
}
