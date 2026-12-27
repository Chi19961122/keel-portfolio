import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { toMetricsLang } from '@/i18n';
import { moveCalendarDate } from '@/lib/dateRange';
import { fmtFullDate, fmtMonthYear } from '@/lib/format';
import { todayISO, toISODate } from '@/lib/today';
import { useUiStore } from '@/store/uiStore';
import { monthOffsetFromKey } from '@/lib/route';

/** 日期格共用一個 Tab 停靠點。翻月後只在鍵盤主動移動時聚焦，避免搶走頁首或月份按鈕的焦點。 */
export function useCalendarNavigation(year: number, month: number, selectedDay?: number | null, onMove?: (date: string) => void) {
  const { t, i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  const [cursor, setCursor] = useState('');
  const pending = useRef('');
  const activeRef = useRef<HTMLButtonElement>(null);
  const today = todayISO();
  const iso = (day: number) => toISODate(new Date(year, month, day));
  const prefix = iso(1).slice(0, 7);
  const initial = selectedDay ? iso(selectedDay) : today.startsWith(prefix) ? today : iso(1);
  const active = !onMove && cursor.startsWith(prefix) ? cursor : initial;

  useLayoutEffect(() => {
    if (active !== pending.current) return;
    pending.current = '';
    activeRef.current?.focus();
  }, [active]);

  const onKey = (e: KeyboardEvent<HTMLButtonElement>, date: string) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return;
    const next = moveCalendarDate(date, e.key, e.shiftKey);
    if (next === null) return;
    e.preventDefault();
    if (next === date) return;
    pending.current = next;
    if (onMove) onMove(next);
    else {
      setCursor(next);
      if (!next.startsWith(prefix)) useUiStore.getState().setMonthOffset(monthOffsetFromKey(next.slice(0, 7)));
    }
  };

  return {
    grid: {
      role: 'group',
      'aria-label': fmtMonthYear(year, month, lang),
      'aria-description': t('calendar.keyHint'),
    },
    day(day: number) {
      const date = iso(day);
      return {
        ref: date === active ? activeRef : undefined,
        tabIndex: date === active ? 0 : -1,
        'aria-current': date === today ? 'date' as const : undefined,
        'aria-description': fmtFullDate(date, lang),
        onFocus: onMove ? undefined : () => setCursor(date),
        onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => onKey(e, date),
      };
    },
  };
}
