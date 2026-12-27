import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findInstrument } from './instruments';
import {
  combineLocalDateTime,
  computeR,
  parseTradeQuantity,
  buildMockTrade,
  computeTradeFields,
  formatR,
  isDifferentLocalDay,
  applyPreferredOrder,
  mostUsedSymbol,
  needsOvernightResolution,
  prefillAccountId,
  sortSymbolsByUsage,
  toLocalTimeInput,
} from './tradeForm';
import { setTodayForTesting } from './today';

// 注入固定「今天」（2026-07-04）讓測試具確定性。
beforeAll(() => setTodayForTesting(new Date(2026, 6, 4)));
afterAll(() => setTodayForTesting(null));


describe('computeTradeFields', () => {
  it('falls back to price-diff×qty when symbol has no instrument spec', () => {
    const c = computeTradeFields({ sym: 'aapl', side: 'Long', entry: 100, exit: 110, qty: 10, date: '2026-07-05', tags: [] });
    expect(c.sym).toBe('AAPL');
    expect(c.pnl).toBe(100); // (110 - 100) * 10（無規格，pointValue 視為 1）
    expect(c.date).toBe('2026-07-05');
    expect(c.tags).toEqual([]); // 未選策略保留空白
    expect(c.charges).toBeNull(); // 無規格不自動帶 charges
  });

  it('falls back for Short when symbol has no instrument spec (price rises = loss)', () => {
    const c = computeTradeFields({ sym: 'TSLA', side: 'Short', entry: 100, exit: 120, qty: 10, date: '2026-07-03', tags: ['news'] });
    expect(c.pnl).toBe(-200); // (100 - 120) * 10
    expect(c.tags).toEqual(['news']);
  });

  it('leaves holdingMinutes null when opened/closed timestamps are missing (no fabricated fallback)', () => {
    const c = computeTradeFields({ sym: 'AAPL', side: 'Long', entry: 100, exit: 110, qty: 10, date: '2026-07-05', tags: [] });
    expect(c.holdingMinutes).toBeNull();
  });

  it('只填 openedAt（無 closedAt）時 holdingMinutes 仍為 null——單邊時間戳可餵進場時段分析，但不足以算持倉時間', () => {
    const c = computeTradeFields({
      sym: 'AAPL', side: 'Long', entry: 100, exit: 110, qty: 10, date: '2026-07-05', tags: [],
      openedAt: '2026-07-05T09:30:00',
    });
    expect(c.holdingMinutes).toBeNull();
  });

  it('defaults missing date to today', () => {
    const c = computeTradeFields({ sym: 'X', side: 'Long', entry: 1, exit: 2, qty: 1, date: '', tags: [] });
    expect(c.date).toBe('2026-07-04');
  });

  it('keeps an explicitly provided net result and rounds a synthetic 12.5-minute trade up', () => {
    const c = computeTradeFields({
      sym: 'MNQ', side: 'Short', entry: 120, exit: 110, qty: 3, date: '2030-01-02', tags: [],
      pnl: 49.75, charges: 1.25, openedAt: '2030-01-02T11:54:00Z', closedAt: '2030-01-02T12:06:30Z',
    }, findInstrument('MNQ'));
    expect(c.grossPnl).toBe(60);
    expect(c.pnl).toBe(49.75);
    expect(c.pnlSource).toBe('provided');
    expect(c.charges).toBe(1.25);
    expect(c.holdingMinutes).toBe(13);
  });

  it('computes multiplier-adjusted P&L for MNQ Long using point value (2 lots, 21500→21550)', () => {
    const mnq = findInstrument('MNQ')!;
    const c = computeTradeFields(
      { sym: 'mnq', side: 'Long', entry: 21500, exit: 21550, qty: 2, date: '2026-07-15', tags: [] },
      mnq,
    );
    expect(c.grossPnl).toBe(200);
    expect(c.pnl).toBe(197.32);
    expect(c.charges).toBe(2.68); // 2 lots × 1.34 round-trip fee（自動帶）
  });

  it('computes multiplier-adjusted P&L for MES Short using point value', () => {
    const mes = findInstrument('MES')!;
    const c = computeTradeFields(
      { sym: 'MES', side: 'Short', entry: 6000, exit: 5990, qty: 1, date: '2026-07-15', tags: [] },
      mes,
    );
    expect(c.grossPnl).toBe(50);
    expect(c.pnl).toBe(48.66);
  });

  it('lets explicit pnl and charges override the auto-computed amounts', () => {
    const mnq = findInstrument('MNQ')!;
    const c = computeTradeFields(
      { sym: 'MNQ', side: 'Long', entry: 21500, exit: 21550, qty: 2, date: '2026-07-15', tags: [], pnl: 999, charges: 5 },
      mnq,
    );
    expect(c.pnl).toBe(999);
    expect(c.charges).toBe(5);
  });
});

describe('交易精度與淨額', () => {
  const input = { sym: 'MNQ', side: 'Long' as const, entry: 21000, exit: 21010, qty: 2, date: '2026-07-15', tags: [] };

  it('自動損益扣一次費用，明確淨額（含零）不重扣', () => {
    const net = buildMockTrade('a', { ...input, charges: 5 }, 'id');
    expect(net).toMatchObject({ pnl: 35, pnlSource: 'calculated', charges: 5 });
    expect(buildMockTrade('a', { ...input, charges: 5, side: 'Short' }, 'id').pnl).toBe(-45);
    for (const pnl of [0, 35, -2.5]) {
      expect(buildMockTrade('a', { ...input, charges: 5, pnl }, 'id')).toMatchObject({ pnl, pnlSource: 'provided' });
    }
  });

  it.each([
    ['6E', 1.1, 1.10005, 6.25], ['M6E', 1.1, 1.1001, 1.25],
    ['SI', 30, 30.005, 25], ['SIL', 30, 30.005, 5], ['X', 1, 1.005, 0.01],
  ] as const)('精確保留 %s 正反一跳', (sym, entry, exit, gross) => {
    const row = { ...input, sym, entry, exit, qty: 1, charges: 0 };
    expect(buildMockTrade('a', row, 'id').pnl).toBe(gross);
    expect(buildMockTrade('a', { ...row, side: 'Short' }, 'id').pnl).toBe(-gross);
  });

  it.each(['', ' ', '0', '-1', '1.5', '1e2', '1口', '2147483648'])('拒絕異常口數 %s', (raw) => {
    expect(parseTradeQuantity(raw)).toBeNull();
  });

  it('合法整數不截斷', () => {
    expect(parseTradeQuantity('2')).toBe(2);
    expect(parseTradeQuantity(' 100 ')).toBe(100);
  });

  it('舊交易改價但選擇保留時，不加入舊資料沒有的費用或來源', () => {
    const original = { ...buildMockTrade('a', input, 'id'), pnl: 19, charges: null, pnlSource: null };
    const kept = buildMockTrade('a', { ...input, exit: 21020, pnl: 19 }, 'id', original);
    expect(kept).toMatchObject({ pnl: 19, charges: null, pnlSource: null });
  });
});

describe('computeR（2026-07 改版：R = pnl ÷ 使用者全部歷史平均虧損）', () => {
  it('計算基本 R', () => {
    expect(computeR(150, 50)).toBe(3);
    expect(computeR(-75, 50)).toBe(-1.5);
  });

  it('averageLoss 為 null（尚無虧損交易）時回傳 null，不得除以 0', () => {
    expect(computeR(100, null)).toBeNull();
  });

  it('averageLoss 為 0 或負值時同樣回傳 null（防呆，理論上不該發生但不得產生 Infinity/NaN）', () => {
    expect(computeR(100, 0)).toBeNull();
    expect(computeR(100, -10)).toBeNull();
  });

  it('用分位金額直接算比例，分組前不捨入，也不因二進位誤差錯過 1.5', () => {
    expect(computeR(100, 3)).toBe(100 / 3);
    expect(computeR(0.15, 0.1)).toBe(1.5);
    expect(computeR(34, 68.31)).toBe(3400 / 6831);
    expect(computeR(-0.01, 100)).toBe(-0.0001);
    expect(computeR(10, NaN)).toBeNull();
    expect(computeR(Infinity, 10)).toBeNull();
  });
});

describe('formatR', () => {
  it('算得出來時格式化成 "X.XR"', () => {
    expect(formatR(150, 50)).toBe('3.0R');
    expect(formatR(-75, 50)).toBe('-1.5R');
  });

  it('臨界值增加小數位，避免 0.0R 與錯誤區間，真正持平照常顯示', () => {
    expect(formatR(34, 68.31)).toBe('0.498R');
    expect(formatR(1.97, 68.31)).toBe('0.03R');
    expect(formatR(-0.01, 100)).toBe('-0.0001R');
    expect(formatR(0, 100)).toBe('0.0R');
    expect(formatR(-0, 100)).toBe('0.0R');
    expect(formatR(49.99, 100)).toBe('0.4999R');
    expect(formatR(-50.01, 100)).toBe('-0.5001R');
    expect(formatR(499999.99, 1000000)).toBe('<0.5R');
    expect(formatR(-0.01, 1000000)).toBe('-1e-8R');
    expect(formatR(1.25, 1)).toBe('1.3R');
    expect(formatR(-1.25, 1)).toBe('-1.3R');
  });

  it('算不出來（averageLoss 為 null）時顯示「—」，不編造任何數字', () => {
    expect(formatR(100, null)).toBe('—');
  });
});

describe('needsOvernightResolution（表單時間欄位三種情境，只有 c 該擋）', () => {
  it('(a) 出場＝進場不算歧義——同分鐘進出是誠實的 0 分鐘 scalp，不是編造', () => {
    expect(needsOvernightResolution('09:30', '09:30')).toBe(false);
  });

  it('(b) 只填一邊不算歧義——沒有比較基準，也不需要兩邊都有', () => {
    expect(needsOvernightResolution('09:30', '')).toBe(false);
    expect(needsOvernightResolution('', '14:00')).toBe(false);
    expect(needsOvernightResolution('', '')).toBe(false);
  });

  it('(c) 出場早於進場才是歧義——唯一該擋、要求使用者勾「隔日平倉」解歧義的情境', () => {
    expect(needsOvernightResolution('14:00', '09:00')).toBe(true);
  });

  it('出場晚於進場（同日內完整交易）不算歧義', () => {
    expect(needsOvernightResolution('09:00', '14:00')).toBe(false);
  });
});

describe('combineLocalDateTime', () => {
  it('組出本地時間的 ISO 字串（不跨日）', () => {
    const iso = combineLocalDateTime('2026-07-15', '09:30');
    const d = new Date(iso!);
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(6); // 0-indexed
    expect(d.getDate()).toBe(15);
    expect(d.getHours()).toBe(9);
    expect(d.getMinutes()).toBe(30);
  });

  it('dayOffset=1 把日期推到隔天（隔日平倉勾選後的出場時間）', () => {
    const iso = combineLocalDateTime('2026-07-15', '01:00', 1);
    const d = new Date(iso!);
    expect(d.getDate()).toBe(16);
    expect(d.getHours()).toBe(1);
  });

  it('date 或 time 任一留空回傳 undefined（不編造時間戳）', () => {
    expect(combineLocalDateTime('', '09:30')).toBeUndefined();
    expect(combineLocalDateTime('2026-07-15', '')).toBeUndefined();
  });
});

describe('toLocalTimeInput / isDifferentLocalDay（編輯模式預填與跨夜預判）', () => {
  it('把 ISO 字串轉回 HH:mm 供 <input type="time"> 預填', () => {
    const iso = combineLocalDateTime('2026-07-15', '09:30')!;
    expect(toLocalTimeInput(iso)).toBe('09:30');
  });

  it('無值回傳空字串', () => {
    expect(toLocalTimeInput(null)).toBe('');
    expect(toLocalTimeInput(undefined)).toBe('');
  });

  it('判斷兩個時間戳是否落在不同本地日曆日', () => {
    const opened = combineLocalDateTime('2026-07-15', '22:00')!;
    const closedSameDay = combineLocalDateTime('2026-07-15', '23:00')!;
    const closedNextDay = combineLocalDateTime('2026-07-15', '01:00', 1)!;
    expect(isDifferentLocalDay(opened, closedSameDay)).toBe(false);
    expect(isDifferentLocalDay(opened, closedNextDay)).toBe(true);
  });
});

describe('mostUsedSymbol', () => {
  it('picks the symbol with the highest occurrence count', () => {
    const trades = [
      { sym: 'AAPL', date: '2026-07-01' },
      { sym: 'TSLA', date: '2026-07-02' },
      { sym: 'AAPL', date: '2026-07-03' },
      { sym: 'AAPL', date: '2026-07-04' },
    ];
    expect(mostUsedSymbol(trades)).toBe('AAPL');
  });

  it('breaks a count tie by the more recent date', () => {
    const trades = [
      { sym: 'AAPL', date: '2026-07-01' },
      { sym: 'AAPL', date: '2026-07-02' },
      { sym: 'TSLA', date: '2026-07-05' },
      { sym: 'TSLA', date: '2026-07-06' },
    ];
    // 兩者各 2 次，TSLA 最近日期（2026-07-06）較新 → 取 TSLA
    expect(mostUsedSymbol(trades)).toBe('TSLA');
  });

  it('returns null for an empty array', () => {
    expect(mostUsedSymbol([])).toBeNull();
  });
});

describe('prefillAccountId（#22 新增交易的帳戶預填規則，使用者裁定）', () => {
  it('剛好一個帳戶被勾選 → 預填它', () => {
    expect(prefillAccountId(['ac-apex-50k'])).toBe('ac-apex-50k');
  });

  it('多於一個帳戶被勾選 → 不預填（任何一個都是任意猜測，回傳空字串）', () => {
    expect(prefillAccountId(['ac-apex-50k', 'ac-topstep-50k'])).toBe('');
  });

  it('沒有任何帳戶被勾選（防呆）→ 同樣不預填', () => {
    expect(prefillAccountId([])).toBe('');
  });
});

describe('applyPreferredOrder', () => {
  it('偏好八檔照裁定順序在前,其餘維持原始相對順序在後', () => {
    const raw = ['MCL', 'SIL', 'ES', 'GC', 'MNQ', '6E', 'MES'];
    expect(applyPreferredOrder(raw)).toEqual(['MNQ', 'MES', 'ES', 'GC', 'MCL', 'SIL', '6E']);
  });

  it('清單裡沒有的偏好代號自動略過,不憑空多出項目', () => {
    expect(applyPreferredOrder(['MCL', 'GC'])).toEqual(['GC', 'MCL']);
  });

  it('與使用頻率排序疊加:無交易時=偏好序,有交易時常用優先、平手退回偏好序', () => {
    const base = applyPreferredOrder(['MCL', 'ES', 'MNQ', 'MES']);
    expect(sortSymbolsByUsage(base, [])).toEqual(['MNQ', 'MES', 'ES', 'MCL']);
    const trades = [
      { sym: 'MCL', date: '2026-07-01' },
      { sym: 'MCL', date: '2026-07-02' },
    ];
    expect(sortSymbolsByUsage(base, trades)).toEqual(['MCL', 'MNQ', 'MES', 'ES']);
  });
});

describe('sortSymbolsByUsage', () => {
  const symbols = ['MNQ', 'NQ', 'MES', 'ES', 'MGC'];

  it('交易筆數多的商品排前面', () => {
    const trades = [
      { sym: 'MES', date: '2026-07-01' },
      { sym: 'MES', date: '2026-07-02' },
      { sym: 'MGC', date: '2026-07-03' },
    ];
    expect(sortSymbolsByUsage(symbols, trades)).toEqual(['MES', 'MGC', 'MNQ', 'NQ', 'ES']);
  });

  it('筆數平手取最近交易日在前(與 mostUsedSymbol 同判準)', () => {
    const trades = [
      { sym: 'MNQ', date: '2026-07-01' },
      { sym: 'ES', date: '2026-07-05' },
    ];
    expect(sortSymbolsByUsage(symbols, trades)).toEqual(['ES', 'MNQ', 'NQ', 'MES', 'MGC']);
  });

  it('完全沒交易紀錄時維持原始順序', () => {
    expect(sortSymbolsByUsage(symbols, [])).toEqual(symbols);
  });

  it('沒交易過的商品維持原始相對順序、整組在有交易者之後', () => {
    const trades = [{ sym: 'MGC', date: '2026-07-01' }];
    expect(sortSymbolsByUsage(symbols, trades)).toEqual(['MGC', 'MNQ', 'NQ', 'MES', 'ES']);
  });

  it('交易裡出現不在清單中的代號不影響輸出(不憑空多出項目)', () => {
    const trades = [{ sym: 'ZZZ', date: '2026-07-01' }];
    expect(sortSymbolsByUsage(symbols, trades)).toEqual(symbols);
  });
});

describe('衍生金額也須符合儲存精度', () => {
  const order = { sym: 'NQ', side: 'Long' as const, date: '2026-12-08', qty: 100000, entry: 100, exit: 10000000000, tags: [] };
  const spec = findInstrument('NQ')!;

  it('正負超出 numeric(18,2) 或無法精確傳遞至分時不應放行', () => {
    for (const side of ['Long', 'Short'] as const) {
      expect(computeTradeFields({ ...order, side }, spec).amountIssue).toBe('pnl');
    }
    expect(computeTradeFields({ ...order, charges: 0.01, qty: 1000 }, spec).amountIssue).toBe('pnl');
    expect(computeTradeFields({ ...order, charges: 0, qty: 1000 }, spec).amountIssue).toBeUndefined();
  });

  it('保留券商已提供的金額，另檢查自動帶出的費用', () => {
    expect(computeTradeFields({ ...order, pnl: 1.25 }, spec).amountIssue).toBeUndefined();
    const expensive = { ...spec, roundTripFee: 5000000000000000 };
    expect(computeTradeFields({ ...order, pnl: 1.25, qty: 2 }, expensive).amountIssue).toBe('charges');
    expect(computeTradeFields({ ...order, qty: 2147483647 }, expensive).amountIssue).toBe('charges');
    expect(computeTradeFields({ ...order, pnl: 1.25, charges: 0 }, expensive).amountIssue).toBeUndefined();
  });
});
