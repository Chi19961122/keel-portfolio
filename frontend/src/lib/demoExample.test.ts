import { describe, expect, it } from 'vitest';
import { buildDemoExample } from './demoExample';

describe('示範教學，按實際損益與報表規則核對', () => {
  it('兩筆交易按商品規格單次扣費，筆記可追溯到各自交易', () => {
    const { trades, journals, week } = buildDemoExample('en');
    expect(trades.map((tr) => [tr.charges, tr.pnl])).toEqual([[4.28, 195.72], [4.28, -84.28]]);
    expect(journals.map((j) => j.tradeId)).toEqual(trades.map((tr) => tr.id));
    expect(week).toMatchObject({ netPnl: 111.44, winRate: 50, tradesCount: 2, hasLegacyPnl: false });
    expect(week.behavior).toMatchObject({ journalCount: 2, emotionCount: 2, mistakeCount: 1 });
    expect(week.behavior.mistakes).toEqual([{ label: 'early', count: 1, totalPnl: -84.28 }]);
    expect(week.bestTrade?.id).toBe(trades[0].id);
    expect(week.worstTrade?.id).toBe(trades[1].id);
  });

  it('以裝置當地時間展示，跨時區仍是相同的兩筆持倉與進場時段', () => {
    const { trades, holding, hourly } = buildDemoExample('zh');
    expect(trades.map((tr) => tr.holdingMinutes)).toEqual([18, 6]);
    expect(holding).toMatchObject({ sampleCount: 2, totalCount: 2, avgText: '12分' });
    expect(hourly.buckets.map((b) => [b.hour, b.pnl])).toEqual([[9, 195.72], [10, -84.28]]);
    expect(buildDemoExample('en').holding.avgText).toBe('12m');
  });
});
