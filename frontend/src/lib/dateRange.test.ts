import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { moveCalendarDate, buildMonthGrid, isoInRange, QUICK_RANGES, resolveDateRange } from './dateRange';
import { setTodayForTesting } from './today';

// 注入固定「今天」（2026-07-04）讓測試具確定性。
beforeAll(() => setTodayForTesting(new Date(2026, 6, 4)));
afterAll(() => setTodayForTesting(null));

describe('buildMonthGrid', () => {
  it('builds July 2026 with 31 in-month days, Sunday-first', () => {
    const cells = buildMonthGrid(2026, 6);
    expect(cells.length % 7).toBe(0);
    const inMonth = cells.filter((c) => c.iso !== null);
    expect(inMonth).toHaveLength(31);
    // 2026-07-01 是星期三（index 3）
    const firstIdx = cells.findIndex((c) => c.dayNum === 1);
    expect(firstIdx).toBe(new Date(2026, 6, 1).getDay());
    expect(cells[firstIdx].iso).toBe('2026-07-01');
  });
});

describe('resolveDateRange', () => {
  it('returns today/week/month/quarter ranges around 2026-07-04', () => {
    const ranges = QUICK_RANGES.map((key) => ({ key, ...resolveDateRange(key) }));
    expect(ranges.map((r) => r.key)).toEqual(['today', 'week', 'month', 'quarter']);
    const month = ranges.find((r) => r.key === 'month')!;
    expect(month.from).toBe('2026-07-01');
    expect(month.to).toBe('2026-07-31');
    const quarter = ranges.find((r) => r.key === 'quarter')!;
    expect(quarter.from).toBe('2026-07-01');
    expect(quarter.to).toBe('2026-09-30');
  });

  it('跨年、跨週和閏月重新換算，指定日與全部則固定', () => {
    const fixed = { from: '2026-12-31', to: '2026-12-31' };
    expect(resolveDateRange('today', '2026-12-31')).toEqual(fixed);
    expect(resolveDateRange(fixed, '2027-01-01')).toBe(fixed);
    expect(resolveDateRange({ from: '', to: '' }, '2027-01-01')).toEqual({ from: '', to: '' });
    expect(resolveDateRange('today', '2027-01-01')).toEqual({ from: '2027-01-01', to: '2027-01-01' });
    expect(resolveDateRange('week', '2027-01-03')).toEqual({ from: '2026-12-28', to: '2027-01-03' });
    expect(resolveDateRange('week', '2027-01-04')).toEqual({ from: '2027-01-04', to: '2027-01-10' });
    expect(resolveDateRange('month', '2028-02-03')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(resolveDateRange('quarter', '2027-01-01')).toEqual({ from: '2027-01-01', to: '2027-03-31' });
  });
});

describe('isoInRange', () => {
  it('respects inclusive bounds and empty (unbounded) sides', () => {
    expect(isoInRange('2026-07-10', { from: '2026-07-05', to: '2026-07-15' })).toBe(true);
    expect(isoInRange('2026-07-20', { from: '2026-07-05', to: '2026-07-15' })).toBe(false);
    expect(isoInRange('2026-07-05', { from: '2026-07-05', to: '2026-07-15' })).toBe(true);
    expect(isoInRange('2026-07-20', { from: '', to: '' })).toBe(true);
  });
});

describe('月曆鍵盤位移', () => {
  it('方向鍵和每週的第一天及最後一天能跨月、跨年', () => {
    expect(moveCalendarDate('2026-12-31', 'ArrowRight')).toBe('2027-01-01');
    expect(moveCalendarDate('2026-01-01', 'ArrowLeft')).toBe('2025-12-31');
    expect(moveCalendarDate('2026-03-03', 'ArrowUp')).toBe('2026-02-24');
    expect(moveCalendarDate('2026-02-27', 'ArrowDown')).toBe('2026-03-06');
    expect(moveCalendarDate('2026-01-01', 'Home')).toBe('2025-12-28');
    expect(moveCalendarDate('2026-12-31', 'End')).toBe('2027-01-02');
    expect(moveCalendarDate('2026-12-31', 'Tab')).toBeNull();
  });

  it('翻月或翻年遇到月底會停在當月可選的最後一天', () => {
    expect(moveCalendarDate('2024-01-31', 'PageDown')).toBe('2024-02-29');
    expect(moveCalendarDate('2024-02-29', 'PageUp', true)).toBe('2023-02-28');
    expect(moveCalendarDate('2026-03-31', 'PageUp')).toBe('2026-02-28');
    expect(moveCalendarDate('2026-03-31', 'PageDown', true)).toBe('2027-03-31');
  });
});
