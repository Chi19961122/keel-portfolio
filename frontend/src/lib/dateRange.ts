/** 篩選用的日期區間（ISO 字串，空字串代表未設）。 */
export interface DateRange {
  from: string;
  to: string;
}

import { parseISODate, todayISO, toISODate } from './today';

export const EMPTY_RANGE: DateRange = { from: '', to: '' };

/** 月曆共用的英文月份／星期標籤（DateRangePicker、SingleDatePicker 共用）。 */
export const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKDAYS_EN = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export interface MonthCell {
  dayNum: number | null;
  iso: string | null;
}

/** 建立某月的日格（週日開頭，去除全空的尾列）。 */
export function buildMonthGrid(year: number, monthIdx: number): MonthCell[] {
  const firstDow = new Date(year, monthIdx, 1).getDay();
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const totalCells = Math.ceil((firstDow + daysInMonth) / 7) * 7;
  const cells: MonthCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const dayNum = i - firstDow + 1;
    const inMonth = dayNum >= 1 && dayNum <= daysInMonth;
    cells.push(
      inMonth
        ? { dayNum, iso: `${year}-${pad2(monthIdx + 1)}-${pad2(dayNum)}` }
        : { dayNum: null, iso: null },
    );
  }
  return cells;
}

/** 以本地日曆日移動，翻月先定位到一號再夾到該月最後一天，避免 1/31 直接跳到三月。 */
export function moveCalendarDate(iso: string, key: string, shift = false): string | null {
  const day = parseISODate(iso);
  const date = day.getDate();
  switch (key) {
    case 'ArrowRight': day.setDate(date + 1); break;
    case 'ArrowLeft': day.setDate(date - 1); break;
    case 'ArrowDown': day.setDate(date + 7); break;
    case 'ArrowUp': day.setDate(date - 7); break;
    case 'Home': day.setDate(date - day.getDay()); break;
    case 'End': day.setDate(date + 6 - day.getDay()); break;
    case 'PageDown':
    case 'PageUp': {
      const delta = (key === 'PageDown' ? 1 : -1) * (shift ? 12 : 1);
      day.setMonth(day.getMonth() + delta, 1);
      const last = new Date(day.getFullYear(), day.getMonth() + 1, 0).getDate();
      day.setDate(Math.min(date, last));
      break;
    }
    default: return null;
  }
  const next = toISODate(day);
  return next.length === 10 ? next : iso;
}

export const QUICK_RANGES = ['today', 'week', 'month', 'quarter'] as const;
export type DateSelection = DateRange | (typeof QUICK_RANGES)[number];

/** 保存快速區間的選項，跨日再換算。日曆手選的日期即使碰巧等於今天，也固定不動。 */
export function resolveDateRange(selection: DateSelection, asOf = todayISO()): DateRange {
  if (typeof selection !== 'string') return selection;
  if (selection === 'today') return { from: asOf, to: asOf };
  const day = parseISODate(asOf);
  if (selection === 'week') {
    day.setDate(day.getDate() - (day.getDay() + 6) % 7);
    const from = toISODate(day);
    day.setDate(day.getDate() + 6);
    return { from, to: toISODate(day) };
  }
  const months = selection === 'quarter' ? 3 : 1;
  const first = Math.floor(day.getMonth() / months) * months;
  return {
    from: toISODate(new Date(day.getFullYear(), first, 1)),
    to: toISODate(new Date(day.getFullYear(), first + months, 0)),
  };
}

/** 判斷 ISO 日期是否落在區間內（含端點）。 */
export function isoInRange(day: string, range: DateRange): boolean {
  if (range.from && day < range.from) return false;
  if (range.to && day > range.to) return false;
  return true;
}
