import { describe, expect, it } from 'vitest';
import { makeTrade } from '@/test/factories';
import { buildBehavior, buildEmotionStats, buildMistakeCosts, type JournalSummary } from './behavior';

function makeJournal(overrides: Partial<JournalSummary> = {}): JournalSummary {
  return {
    tradeId: 'x',
    accountId: 'a1',
    symbol: 'AAPL',
    date: '2026-07-01',
    emotions: [],
    mistakes: [],
    ...overrides,
  };
}

const trades = [
  makeTrade({ id: 't1', accountId: 'a1', sym: 'AAPL', date: '2026-07-01', pnl: 100 }),
  makeTrade({ id: 't2', accountId: 'a1', sym: 'AAPL', date: '2026-07-01', pnl: 20 }), // 同日同商品的另一筆：各自獨立，不合併
  makeTrade({ id: 't3', accountId: 'a1', sym: 'TSLA', date: '2026-07-02', pnl: -80 }),
];

it('統計樣本以選取交易為準，空白筆記、未勾選與一筆多個勾選都只計一次', () => {
  const journals = [
    makeJournal({ tradeId: 't1', emotions: ['Calm', 'Glad'], mistakes: [{ label: 'No', checked: false }] }),
    makeJournal({ tradeId: 't2', mistakes: [{ label: 'A', checked: true }, { label: 'B', checked: true }] }),
    makeJournal({ tradeId: 't3', date: '2026-07-02' }),
    makeJournal({ tradeId: 'not-selected', emotions: ['FOMO'] }),
    makeJournal({ tradeId: 't1', accountId: 'another', emotions: ['Other'] }),
  ];
  const report = buildBehavior(trades, journals);
  expect(report).toMatchObject({ journalCount: 3, emotionCount: 1, mistakeCount: 1 });
  expect(report.emotions.map((e) => e.emotion)).toEqual(['Calm', 'Glad']);
  expect(report.mistakes.map((m) => m.label)).toEqual(['A', 'B']);
});

describe('buildEmotionStats', () => {
  it('aggregates the linked trade pnl per emotion (one journal per trade, joined by tradeId)', () => {
    const journals = [
      makeJournal({ tradeId: 't1', emotions: ['FOMO', 'Anxious'] }),
      makeJournal({ tradeId: 't3', emotions: ['FOMO'] }),
    ];
    const stats = buildEmotionStats(trades, journals);
    expect(stats).toEqual([
      { emotion: 'FOMO', count: 2, totalPnl: 20, avgPnl: 10 }, // 100 + (-80)，不再混入同日另一筆的 20
      { emotion: 'Anxious', count: 1, totalPnl: 100, avgPnl: 100 },
    ]);
  });

  it('same-day same-symbol trades keep their own emotion and pnl', () => {
    const journals = [
      makeJournal({ tradeId: 't1', emotions: ['Calm'] }),
      makeJournal({ tradeId: 't2', emotions: ['Revenge'] }),
    ];
    const stats = buildEmotionStats(trades, journals);
    expect(stats).toEqual([
      { emotion: 'Calm', count: 1, totalPnl: 100, avgPnl: 100 },
      { emotion: 'Revenge', count: 1, totalPnl: 20, avgPnl: 20 },
    ]);
  });

  it('excludes journals whose trade is not in the trade list', () => {
    const journals = [makeJournal({ tradeId: 'gone', symbol: 'AAPL', date: '2026-07-01', emotions: ['Calm'] })];
    expect(buildEmotionStats(trades, journals)).toEqual([]);
  });
});

describe('buildMistakeCosts', () => {
  it('sums cost per checked mistake only, most costly first', () => {
    const journals = [
      makeJournal({
        tradeId: 't1',
        mistakes: [
          { label: 'Chased entry', checked: true },
          { label: 'Moved stop loss', checked: false }, // 未勾選 → 不計
        ],
      }),
      makeJournal({
        tradeId: 't3',
        mistakes: [{ label: 'Chased entry', checked: true }, { label: 'Revenge trade', checked: true }],
      }),
    ];
    const costs = buildMistakeCosts(trades, journals);
    expect(costs).toEqual([
      { label: 'Revenge trade', count: 1, totalPnl: -80 },
      { label: 'Chased entry', count: 2, totalPnl: 20 }, // 100 - 80
    ]);
  });
});

it('單筆含分位的負數保留到行為明細，不可在圖表和複製內容出現兩個總額', () => {
  const report = buildBehavior([makeTrade({ id: 't1', pnl: -10.5 })], [
    makeJournal({ tradeId: 't1', emotions: ['Calm', 'Calm'], mistakes: [{ label: 'Late', checked: true }] }),
  ]);
  expect(report.emotions).toEqual([{ emotion: 'Calm', count: 1, avgPnl: -10.5, totalPnl: -10.5 }]);
  expect(report.mistakes[0].totalPnl).toBe(-10.5);
});
