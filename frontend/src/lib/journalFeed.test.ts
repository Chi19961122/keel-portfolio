import { describe, it, expect } from 'vitest';
import { buildJournalFeed, groupJournalFeedByDay, buildJournalCalendar, paginateJournal } from './journalFeed';
import type { JournalSummary } from './behavior';
import type { DailySummaryListItem } from './dailySummary';
import { makeTrade } from '@/test/factories';

const journal = (o: Partial<JournalSummary>): JournalSummary => ({
  tradeId: 'a1#0',
  accountId: 'a1',
  symbol: 'AAPL',
  date: '2026-07-01',
  emotions: [],
  mistakes: [],
  noteSnippet: null,
  ...o,
});

const daily = (o: Partial<DailySummaryListItem>): DailySummaryListItem => ({
  entryDate: '2026-07-01',
  mood: null,
  noteSnippet: null,
  ...o,
});

describe('日誌查詢', () => {
  const day = '2026-07-02';
  const later = '2026-07-03';
  const before = '等候成交量。'.repeat(40);
  const params = {
    trades: [
      makeTrade({ id: 't1', sym: 'NQ', date: day, tags: ['第一波'], pnl: 102 }),
      makeTrade({ id: 't2', sym: 'MES', date: day, tags: [], pnl: -50.05 }),
    ],
    journals: [
      journal({ tradeId: 't1', noteSnippet: before.slice(0, 140), noteTruncated: true,
        emotions: ['有耐心'], mistakes: [{ label: '錯過', checked: true }, { label: '追高', checked: false }] }),
      journal({ tradeId: 't2', noteSnippet: '再次等候' }),
      journal({ tradeId: 'other', noteSnippet: '其他帳戶' }),
    ],
    dailies: [daily({ entryDate: day, mood: 'Calm', noteSnippet: '收盤前先檢查風險。' }),
      daily({ entryDate: later, mood: 'Patient', noteTruncated: true, noteSnippet: before.slice(0, 140) })],
    filter: 'all' as const,
  };
  const search = (query: string) => ({
    query,
    tradeText: { t1: before + '📈 [Break.Out] 後回踩。' },
    dailyText: { [later]: before + '📈 [break.out] 後減量。' },
    moodLabel: (value: string) => value === 'Calm' ? '平靜' : value,
  });

  it('跨過摘要搜尋文字，顯示含關鍵字的前後文，無交易日保留，整日統計不因篇數重算', () => {
    const groups = groupJournalFeedByDay({ ...params, search: search('  [break.OUT] ') });
    expect(groups).toHaveLength(2);
    expect(groups[0].daily?.snippet).toContain('📈 [break.out] 後減量');
    expect(groups[0].daily?.snippet?.length).toBeLessThanOrEqual(140);
    expect(groups[0].stats.trades).toBe(0);
    expect(groups[1].daily).toBeNull();
    expect(groups[1].tradeItems).toHaveLength(1);
    expect(groups[1].tradeItems[0].snippet).toContain('📈 [Break.Out] 後回踩');
    expect(groups[1].stats).toEqual({ trades: 2, winRate: 50, pnl: 51.95 });
    expect(groupJournalFeedByDay({ ...params, range: { from: day, to: day }, search: search('回踩') })).toHaveLength(1);
    expect(groupJournalFeedByDay({ ...params, filter: 'daily', search: search('回踩') })).toEqual([]);
    expect(groupJournalFeedByDay({ ...params, search: search('    ') })).toEqual(groupJournalFeedByDay(params));
  });

  it('可找商品、標籤、情緒、已勾選的錯誤與在地化心情，不洩漏未選帳戶', () => {
    for (const query of ['nq', '第一波', '有耐心', '錯過']) {
      const groups = groupJournalFeedByDay({ ...params, search: search(query) });
      expect(groups).toHaveLength(1);
      expect(groups[0].tradeItems.map((i) => i.trade.id)).toEqual(['t1']);
      expect(groups[0].daily).toBeNull();
    }
    for (const query of ['平靜', 'calm', '先檢查']) {
      expect(groupJournalFeedByDay({ ...params, search: search(query) })[0].daily?.mood).toBe('Calm');
    }
    for (const query of ['追高', '其他帳戶', 'ＮＯＴＨＥＲＥ', '.*']) {
      expect(groupJournalFeedByDay({ ...params, search: search(query) })).toEqual([]);
    }
  });
});

describe('buildJournalFeed', () => {
  it('每日總結卡帶當日交易損益合計', () => {
    const trades = [
      makeTrade({ date: '2026-07-01', pnl: 100 }),
      makeTrade({ date: '2026-07-01', sym: 'TSLA', pnl: -30 }),
    ];
    const feed = buildJournalFeed({ trades, journals: [], dailies: [daily({ entryDate: '2026-07-01', mood: 'Calm' })], filter: 'daily' });
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({ type: 'daily', mood: 'Calm', pnl: 70 });
  });

  it('交易筆記卡：每篇筆記一張，損益／方向取自該筆交易（同日同商品的兄弟交易不合併）', () => {
    const trades = [
      makeTrade({ id: 't1', accountId: 'a1', sym: 'AAPL', date: '2026-07-01', side: 'Short', pnl: 50 }),
      makeTrade({ id: 't2', accountId: 'a1', sym: 'AAPL', date: '2026-07-01', side: 'Long', pnl: 20 }),
    ];
    const feed = buildJournalFeed({
      trades,
      journals: [journal({ tradeId: 't1' }), journal({ tradeId: 't2' })],
      dailies: [],
      filter: 'trade',
    });
    expect(feed).toHaveLength(2);
    expect(feed[0]).toMatchObject({ type: 'trade', sym: 'AAPL', side: 'Short', pnl: 50 });
    expect(feed[1]).toMatchObject({ type: 'trade', sym: 'AAPL', side: 'Long', pnl: 20 });
  });

  it('只有一筆有筆記時，同日同商品的另一筆沒有卡', () => {
    const trades = [
      makeTrade({ id: 't1', date: '2026-07-01', pnl: 50 }),
      makeTrade({ id: 't2', date: '2026-07-01', pnl: 20 }),
    ];
    const feed = buildJournalFeed({ trades, journals: [journal({ tradeId: 't2' })], dailies: [], filter: 'trade' });
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({ pnl: 20 });
  });

  it('以 tradeId 對回交易，不看摘要自帶的 帳戶/商品/日期', () => {
    const trades = [makeTrade({ id: 't1', sym: 'AAPL', date: '2026-07-01', pnl: 9 })];
    const feed = buildJournalFeed({
      trades,
      journals: [journal({ tradeId: 't1', symbol: 'TSLA', date: '2026-01-01', accountId: 'zzz' })],
      dailies: [],
      filter: 'trade',
    });
    expect(feed[0]).toMatchObject({ sym: 'AAPL', date: '2026-07-01', pnl: 9 });
  });

  it('單筆卡摘要優先取 noteSnippet（mistakes 已另以紅 chip 呈現），無筆記才退回勾選的 mistake', () => {
    const trades = [makeTrade({ date: '2026-07-01' })];
    const withNote = buildJournalFeed({
      trades,
      journals: [journal({ mistakes: [{ label: 'Chased entry', checked: false }, { label: 'Moved stop', checked: true }], noteSnippet: 'note text' })],
      dailies: [],
      filter: 'trade',
    });
    expect((withNote[0] as { snippet: string }).snippet).toBe('note text');

    const noNote = buildJournalFeed({
      trades,
      journals: [journal({ mistakes: [{ label: 'Moved stop', checked: true }], noteSnippet: null })],
      dailies: [],
      filter: 'trade',
    });
    expect((noNote[0] as { snippet: string }).snippet).toBe('Moved stop');
  });

  it('孤兒日記（無對應交易）略過', () => {
    const feed = buildJournalFeed({ trades: [], journals: [journal({})], dailies: [], filter: 'trade' });
    expect(feed).toHaveLength(0);
  });

  it('混排依日期新→舊，同日每日總結優先', () => {
    const trades = [
      makeTrade({ id: 'AAPL', sym: 'AAPL', date: '2026-07-01' }),
      makeTrade({ id: 'TSLA', sym: 'TSLA', date: '2026-07-03' }),
    ];
    const feed = buildJournalFeed({
      trades,
      journals: [journal({ tradeId: 'AAPL', symbol: 'AAPL', date: '2026-07-01' }), journal({ tradeId: 'TSLA', symbol: 'TSLA', date: '2026-07-03' })],
      dailies: [daily({ entryDate: '2026-07-01' }), daily({ entryDate: '2026-07-03' })],
      filter: 'all',
    });
    // 期望順序：07-03 daily, 07-03 trade, 07-01 daily, 07-01 trade
    expect(feed.map((f) => `${f.date}-${f.type}`)).toEqual([
      '2026-07-03-daily',
      '2026-07-03-trade',
      '2026-07-01-daily',
      '2026-07-01-trade',
    ]);
  });

  it('filter=all 合併每日與單筆；daily / trade 各自過濾', () => {
    const trades = [makeTrade({ date: '2026-07-01' })];
    const args = { trades, journals: [journal({})], dailies: [daily({})] };
    expect(buildJournalFeed({ ...args, filter: 'all' })).toHaveLength(2);
    expect(buildJournalFeed({ ...args, filter: 'daily' })).toHaveLength(1);
    expect(buildJournalFeed({ ...args, filter: 'trade' })).toHaveLength(1);
  });

  it('單筆卡帶代表交易（供現算 R）、tags、mistakes、screenshotCount', () => {
    // R 已不是 Trade 的欄位（2026-07 改版）：卡片改帶代表交易本身（trade），
    // 呼叫端用 trade.pnl ÷ averageLoss 現算 R，這裡只驗證代表交易被正確帶出。
    const trades = [makeTrade({ date: '2026-07-01', pnl: 250, tags: ['breakout', 'gap'] })];
    const feed = buildJournalFeed({
      trades,
      journals: [
        journal({
          mistakes: [{ label: 'Moved stop', checked: true }, { label: 'Chased', checked: false }],
          screenshotCount: 3,
        }),
      ],
      dailies: [],
      filter: 'trade',
    });
    expect(feed[0]).toMatchObject({
      type: 'trade',
      tags: ['breakout', 'gap'],
      mistakes: ['Moved stop'],
      screenshotCount: 3,
    });
    expect((feed[0] as { trade: { pnl: number } }).trade.pnl).toBe(250);
  });
});

describe('groupJournalFeedByDay', () => {
  it('依日期分組、新→舊，並帶星期', () => {
    const trades = [
      makeTrade({ id: 'AAPL', sym: 'AAPL', date: '2026-07-01' }),
      makeTrade({ id: 'TSLA', sym: 'TSLA', date: '2026-07-03' }),
    ];
    const groups = groupJournalFeedByDay({
      trades,
      journals: [journal({ tradeId: 'AAPL', symbol: 'AAPL', date: '2026-07-01' }), journal({ tradeId: 'TSLA', symbol: 'TSLA', date: '2026-07-03' })],
      dailies: [],
      filter: 'all',
    });
    expect(groups.map((g) => g.date)).toEqual(['2026-07-03', '2026-07-01']);
    // 2026-07-03 為週五（5）、2026-07-01 為週三（3）
    expect(groups.map((g) => g.weekday)).toEqual([5, 3]);
  });

  it('跨月分組保序（新→舊）', () => {
    const trades = [
      makeTrade({ id: 'AAPL', sym: 'AAPL', date: '2026-06-30' }),
      makeTrade({ id: 'TSLA', sym: 'TSLA', date: '2026-07-02' }),
    ];
    const groups = groupJournalFeedByDay({
      trades,
      journals: [],
      dailies: [daily({ entryDate: '2026-06-30' }), daily({ entryDate: '2026-07-02' })],
      filter: 'all',
    });
    expect(groups.map((g) => g.date)).toEqual(['2026-07-02', '2026-06-30']);
  });

  it('當日統計來自該日全部交易（非只有筆記的）', () => {
    const trades = [
      makeTrade({ id: 'AAPL', sym: 'AAPL', date: '2026-07-01', pnl: 100 }),
      makeTrade({ id: 'TSLA', sym: 'TSLA', date: '2026-07-01', pnl: -40 }),
      makeTrade({ id: 'NVDA', sym: 'NVDA', date: '2026-07-01', pnl: 60 }),
    ];
    // 只有 AAPL 這筆有日記
    const groups = groupJournalFeedByDay({
      trades,
      journals: [journal({ tradeId: 'AAPL', symbol: 'AAPL', date: '2026-07-01' })],
      dailies: [],
      filter: 'all',
    });
    expect(groups).toHaveLength(1);
    expect(groups[0].stats).toEqual({ trades: 3, winRate: 67, pnl: 120 });
    expect(groups[0].tradeItems).toHaveLength(1);
  });

  it('當日有日記但無交易：仍成組、stats.trades = 0', () => {
    const groups = groupJournalFeedByDay({
      trades: [],
      journals: [],
      dailies: [daily({ entryDate: '2026-07-05', mood: 'Calm' })],
      filter: 'all',
    });
    expect(groups).toHaveLength(1);
    expect(groups[0].stats).toEqual({ trades: 0, winRate: 0, pnl: 0 });
    expect(groups[0].daily).toMatchObject({ type: 'daily', mood: 'Calm' });
  });

  it('型別篩選後空組隱藏（只有每日總結的日在 filter=trade 下消失）', () => {
    const trades = [makeTrade({ id: 'AAPL', sym: 'AAPL', date: '2026-07-02' })];
    const args = {
      trades,
      journals: [journal({ tradeId: 'AAPL', symbol: 'AAPL', date: '2026-07-02' })],
      dailies: [daily({ entryDate: '2026-07-01' })], // 07-01 只有每日總結、無交易
    };
    const all = groupJournalFeedByDay({ ...args, filter: 'all' });
    expect(all.map((g) => g.date)).toEqual(['2026-07-02', '2026-07-01']);

    const perTrade = groupJournalFeedByDay({ ...args, filter: 'trade' });
    expect(perTrade.map((g) => g.date)).toEqual(['2026-07-02']); // 07-01 隱藏

    const dailyOnly = groupJournalFeedByDay({ ...args, filter: 'daily' });
    expect(dailyOnly.map((g) => g.date)).toEqual(['2026-07-01']); // 07-02 隱藏（無每日總結）
  });

  it('日期範圍：範圍外的分組整組隱藏，範圍內保留', () => {
    const trades = [
      makeTrade({ id: 'AAPL', sym: 'AAPL', date: '2026-07-01' }),
      makeTrade({ id: 'TSLA', sym: 'TSLA', date: '2026-07-05' }),
      makeTrade({ id: 'NVDA', sym: 'NVDA', date: '2026-07-10' }),
    ];
    const args = {
      trades,
      journals: [
        journal({ tradeId: 'AAPL', symbol: 'AAPL', date: '2026-07-01' }),
        journal({ tradeId: 'TSLA', symbol: 'TSLA', date: '2026-07-05' }),
        journal({ tradeId: 'NVDA', symbol: 'NVDA', date: '2026-07-10' }),
      ],
      dailies: [],
      filter: 'all' as const,
    };
    // 範圍 07-03 ~ 07-08：只有 07-05 落在範圍內
    const inRange = groupJournalFeedByDay({ ...args, range: { from: '2026-07-03', to: '2026-07-08' } });
    expect(inRange.map((g) => g.date)).toEqual(['2026-07-05']);
  });

  it('日期範圍含端點；全部範圍外則空', () => {
    const trades = [makeTrade({ id: 'AAPL', sym: 'AAPL', date: '2026-07-05' })];
    const args = {
      trades,
      journals: [journal({ tradeId: 'AAPL', symbol: 'AAPL', date: '2026-07-05' })],
      dailies: [],
      filter: 'all' as const,
    };
    // 端點含入
    expect(groupJournalFeedByDay({ ...args, range: { from: '2026-07-05', to: '2026-07-05' } }).map((g) => g.date)).toEqual(['2026-07-05']);
    // 全部落在範圍外
    expect(groupJournalFeedByDay({ ...args, range: { from: '2026-07-06', to: '2026-07-10' } })).toHaveLength(0);
  });

  it('未給範圍或空範圍＝不過濾（全部）', () => {
    const trades = [
      makeTrade({ id: 'AAPL', sym: 'AAPL', date: '2026-07-01' }),
      makeTrade({ id: 'TSLA', sym: 'TSLA', date: '2026-07-05' }),
    ];
    const args = {
      trades,
      journals: [
        journal({ tradeId: 'AAPL', symbol: 'AAPL', date: '2026-07-01' }),
        journal({ tradeId: 'TSLA', symbol: 'TSLA', date: '2026-07-05' }),
      ],
      dailies: [],
      filter: 'all' as const,
    };
    // 省略 range
    expect(groupJournalFeedByDay({ ...args }).map((g) => g.date)).toEqual(['2026-07-05', '2026-07-01']);
    // 空範圍（EMPTY_RANGE）
    expect(groupJournalFeedByDay({ ...args, range: { from: '', to: '' } }).map((g) => g.date)).toEqual([
      '2026-07-05',
      '2026-07-01',
    ]);
  });
});

describe('paginateJournal', () => {
  it('一般日期不跨頁，超過單頁的交易日分批但不重複總結，保留整日績效與日期索引', () => {
    const sizes = [10, 20, 49, 3];
    const trades = sizes.flatMap((count, i) => Array.from({ length: count }, (_, n) =>
      makeTrade({ date: '2026-07-0' + (4 - i), id: i + '-' + n, pnl: 0.01 })));
    const groups = groupJournalFeedByDay({ trades,
      dailies: [daily({ entryDate: '2026-07-02' })],
      journals: trades.map(({ id }) => journal({ tradeId: id })), filter: 'all',
    });
    const { pages, firstPage, total } = paginateJournal(groups);
    expect(total).toBe(83);
    expect(pages.map(({ start, end }) => [start, end])).toEqual([[0, 10], [10, 30], [30, 55], [55, 80], [80, 83]]);
    const items = pages.flatMap((page) => page.days);
    expect(items.flatMap((g) => g.tradeItems.map((item) => item.trade.id))).toEqual(trades.map((tr) => tr.id));
    expect(firstPage.get('2026-07-02')).toBe(2);
    expect(items[2].daily).toBeTruthy();
    expect(items[2].tradeItems).toHaveLength(24);
    expect(items[3].daily).toBeNull();
    expect(items[3].continued).toBe(true);
    expect(items[3].stats).toEqual({ trades: 49, winRate: 100, pnl: 0.49 });
    expect(groups[2].tradeItems).toHaveLength(49);
  });

  it('空集合及只有每日總結也可正確切頁，不產生空白頁', () => {
    expect(paginateJournal([])).toMatchObject({ total: 0, pages: [] });
    const groups = groupJournalFeedByDay({
      trades: [], journals: [], filter: 'daily',
      dailies: Array.from({ length: 26 }, (_, i) => daily({ entryDate: '2026-07-' + String(i + 1).padStart(2, '0') })),
    });
    expect(paginateJournal(groups).pages.map((p) => p.days.length)).toEqual([25, 1]);
    expect(paginateJournal(groups.slice(0, 25)).pages).toHaveLength(1);
  });
});

describe('buildJournalCalendar', () => {
  it('每日總結與逐筆各計一篇，同日只加一次，未寫筆記的日期不計入金額', () => {
    const trades = [
      makeTrade({ id: 'a', date: '2026-07-03', pnl: 120.23 }),
      makeTrade({ id: 'b', date: '2026-07-03', pnl: -65.04 }),
      makeTrade({ id: 'c', date: '2026-07-03', pnl: 0.01 }),
      makeTrade({ id: 'd', date: '2026-07-04', pnl: 98.99 }),
      makeTrade({ id: 'e', date: '2026-08-03', pnl: 16 }),
    ];
    const cal = buildJournalCalendar({
      trades,
      journals: ['a', 'b', 'e', 'other'].map((tradeId) => journal({ tradeId })),
      dailies: ['2026-07-03', '2026-07-05', '2026-08-03'].map((entryDate) => daily({ entryDate })),
      year: 2026, month: 6,
    });
    expect(cal.entryCount).toBe(4);
    expect(cal.days.map((item) => item.day)).toEqual([3, 5]);
    expect(cal.netPnl).toBe(55.2);
  });

  it('多筆分位損益抵銷為零時，日期色彩保持中性', () => {
    const cal = buildJournalCalendar({
      trades: [0.10, 0.20, -0.30].map((pnl) => makeTrade({ date: '2026-07-09', pnl })),
      journals: [], dailies: [daily({ entryDate: '2026-07-09' })], year: 2026, month: 6,
    });
    expect(cal.days[0]).toMatchObject({ pnl: 0, positive: null });
    expect(cal.netPnl).toBe(0);
  });

  it('只在本月有日記的日期含舊交易時，才需標示帳載損益', () => {
    const trades = [
      makeTrade({ date: '2026-07-01', pnl: 30, pnlSource: 'calculated' }),
      makeTrade({ date: '2026-07-02', pnl: 20, pnlSource: null }),
      makeTrade({ date: '2026-08-01', pnl: 10, pnlSource: 'legacy' }),
    ];
    const calendar = (days: string[]) => buildJournalCalendar({
      trades, year: 2026, month: 6, journals: [], dailies: days.map((entryDate) => daily({ entryDate })),
    });
    expect(calendar(['2026-07-01', '2026-08-01']).hasLegacyPnl).toBe(false);
    expect(calendar(['2026-07-02']).hasLegacyPnl).toBe(true);
  });

  it('只納入指定月份、依日序，帶當日盈虧正負', () => {
    const trades = [
      makeTrade({ id: 'AAPL', sym: 'AAPL', date: '2026-07-03', pnl: 120 }),
      makeTrade({ id: 'TSLA', sym: 'TSLA', date: '2026-07-01', pnl: -50 }),
      makeTrade({ id: 'NVDA', sym: 'NVDA', date: '2026-08-01', pnl: 200 }), // 他月，排除
    ];
    const cal = buildJournalCalendar({
      trades,
      journals: [
        journal({ tradeId: 'AAPL', symbol: 'AAPL', date: '2026-07-03' }),
        journal({ tradeId: 'TSLA', symbol: 'TSLA', date: '2026-07-01' }),
        journal({ tradeId: 'NVDA', symbol: 'NVDA', date: '2026-08-01' }),
      ],
      dailies: [],
      year: 2026,
      month: 6, // 七月（0-based）
    });
    expect(cal.days.map((d) => d.day)).toEqual([1, 3]);
    expect(cal.days.map((d) => d.positive)).toEqual([false, true]);
    expect(cal.entryCount).toBe(2);
    expect(cal.netPnl).toBe(70); // -50 + 120
  });

  it('當日有每日總結但無交易：納入、pnl 0、維持中性', () => {
    const cal = buildJournalCalendar({
      trades: [],
      journals: [],
      dailies: [daily({ entryDate: '2026-07-09' })],
      year: 2026,
      month: 6,
    });
    expect(cal.days).toEqual([{ date: '2026-07-09', day: 9, pnl: 0, positive: null }]);
    expect(cal.entryCount).toBe(1);
    expect(cal.netPnl).toBe(0);
  });

  it('孤兒日記（無對應交易）不計入月曆日', () => {
    const cal = buildJournalCalendar({
      trades: [],
      journals: [journal({ tradeId: 'AAPL', symbol: 'AAPL', date: '2026-07-04' })],
      dailies: [],
      year: 2026,
      month: 6,
    });
    expect(cal.days).toHaveLength(0);
    expect(cal.entryCount).toBe(0);
  });
});
