import { describe, expect, it } from 'vitest';
import { tradeElapsedMs, tradeInstant } from './tradeTime';

describe('交易時間戳', () => {
  it('時區偏移與省略的小數尾零不影響重複判定', () => {
    expect(tradeInstant('2026-07-01T02:19:01.12+08:00')).toEqual(tradeInstant('2026-06-30T18:19:01.120000Z'));
  });

  it('跨過整秒仍能區分一微秒的先後', () => {
    const a = '2026-06-30T23:59:59.999999Z';
    const b = '2026-07-01T00:00:00Z';
    expect(tradeElapsedMs(a, b)).toBeCloseTo(0.001, 8);
    expect(tradeElapsedMs(b, a)).toBeCloseTo(-0.001, 8);
  });
});
