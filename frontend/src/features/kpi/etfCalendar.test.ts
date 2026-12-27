import { afterEach, expect, it } from 'vitest';
import { buildCalendar } from '@/lib/metrics';
import { setTodayForTesting } from '@/lib/today';
import { etfCalendar } from './etfCalendar';

afterEach(() => setTodayForTesting(null));

it('買進成本依日、週、月加總含費金額，無交易日保留空格，跨月不混入', () => {
  setTodayForTesting(new Date(2026, 1, 1));
  const calendar = buildCalendar(0);
  const lot = { sym: '0050', date: '2026-02-03', entry: 15.11, qty: 3, exit: 19, charges: 1 };
  const result = etfCalendar(calendar, [
    lot,
    { ...lot, sym: '0056', entry: 20.43, qty: 2 },
    { ...lot, date: '2026-02-12' },
    { ...lot, date: '2026-01-31' },
  ]);
  expect(result.daily).toHaveLength(28);
  expect(result.daily.slice(0, 4)).toEqual([null, null, 88.19, null]);
  expect(result.weeks.map(w => w.cost)).toEqual([88.19, 46.33, 0, 0]);
  expect(result.points[10].value).toBe(88.19);
  expect(result.points[11].value).toBe(134.52);
  expect(result.points[27].value).toBe(result.cost);
  expect(result).toMatchObject({ count: 3, shares: 8, days: 2, funds: 2, cost: 134.52 });
});

it('參考價變更只影響估算市值與未實現損益，不改寫先前投入曲線', () => {
  setTodayForTesting(new Date(2024, 1, 29));
  const calendar = buildCalendar(0);
  const lot = { date: '2024-02-29', sym: '0050', qty: 10, entry: 55.25, charges: 1 };
  const down = etfCalendar(calendar, [{ ...lot, exit: 40 }]);
  const up = etfCalendar(calendar, [{ ...lot, exit: 75 }]);
  expect(down.points).toHaveLength(29);
  expect(down.pnl).toBeLessThan(0);
  expect(up.pnl).toBeGreaterThan(0);
  expect(up.points).toEqual(down.points);
  expect(up.daily[28]).toBe(553.5);
});
