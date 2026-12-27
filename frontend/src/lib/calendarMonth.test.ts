import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { currentReviewDate, latestTradeDate, latestTradeMonthOffset } from './calendarMonth';
import { setTodayForTesting } from './today';

const d = (date: string) => ({ date });

it('一般版休市仍預設今天，既有選擇優先', () => {
  const today = '2026-11-15';
  const last = latestTradeDate([d('2026-11-13'), d('2026-11-16'), d('2026-11-04')], today);
  expect(last).toBe('2026-11-13');
  expect(currentReviewDate(today, last)).toBe(today);
  expect(currentReviewDate(today, last, '2026-11-07')).toBe('2026-11-07');
});

describe('latestTradeMonthOffset', () => {
  beforeAll(() => setTodayForTesting(new Date(2026, 10, 14))); // 2026-11
  afterAll(() => setTodayForTesting(null));

  it('沒有交易回 0', () => {
    expect(latestTradeMonthOffset([])).toBe(0);
  });

  it('本月就有交易回 0（即使也有更早的）', () => {
    expect(latestTradeMonthOffset([d('2026-07-28'), d('2026-11-02')])).toBe(0);
  });

  it('本月沒有交易：回最近一筆所在月份的負 offset', () => {
    expect(latestTradeMonthOffset([d('2026-03-10'), d('2026-07-28'), d('2026-07-01')])).toBe(-4);
  });

  it('跨年也正確', () => {
    expect(latestTradeMonthOffset([d('2025-12-31')])).toBe(-11);
    expect(latestTradeMonthOffset([d('2025-01-05')])).toBe(-22);
  });
});
