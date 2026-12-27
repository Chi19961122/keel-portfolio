import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fmtBalance, fmtCompactMoney, fmtMoney, fmtMoneyExact, fmtShortDate, fmtSummary, roundMoney } from './format';
import { setTodayForTesting } from './today';

describe('roundMoney', () => {
  it('一律遠離 0（財務慣例），與 Math.round 對負數的行為不同', () => {
    // 這就是 R2 的一半成因：Math.round(-62.5) 是 -62，往 +∞。
    expect(Math.round(-62.5)).toBe(-62);
    expect(roundMoney(-62.5)).toBe(-63);
    expect(roundMoney(62.5)).toBe(63);
  });

  it('非 .5 的一般情況與 Math.round 一致', () => {
    expect(roundMoney(-62.4)).toBe(-62);
    expect(roundMoney(-62.6)).toBe(-63);
    expect(roundMoney(0)).toBe(0);
  });
});

describe('金額顯示的捨入一致性', () => {
  // R2：同一個 -62.50 在日曆格（fmtCompactMoney）與當日明細（fmtMoney）
  // 曾顯示成兩個數字。兩者必須永遠一致。
  const cases = [-62.5, 62.5, -0.5, 0.5, -199.5, 200.5, -1234.5];

  it.each(cases)('fmtMoney 與 fmtCompactMoney 對 %s 的捨入結果相同', (n) => {
    const money = fmtMoney(n).replace(/[$,]/g, '');
    const compact = fmtCompactMoney(n);
    expect(compact).toBe(money);
  });
});

it('清單交替使用不同金額精度時保留原有分組、尾數與捨入方式', () => {
  for (const n of [1234.5, -1234.5, 20002.375, 0, -0, 1.005, -0.005, 1e8]) {
    for (const digits of [2, 0, 3, 1, 0]) {
      const text = Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: digits });
      expect(fmtBalance(n, digits)).toBe((n < 0 ? '-$' : '$') + text);
      const sign = n < 0 ? '-' : n > 0 ? '+' : '';
      const exact = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      expect(fmtMoneyExact(n)).toBe(sign + '$' + exact);
      expect(fmtMoney(n, digits)).toBe(sign + '$' + (!digits && n && Math.abs(n) < 0.5 ? exact : text));
    }
  }
});

describe('fmtCompactMoney', () => {
  it.each([
    [-2.50, '-2.50'], [131.25, '+131.25'], [0, '0.00'], [-0.5, '-0.50'],
    [999.99, '+999.99'], [-1111.25, '≈-1111'], [1234, '+1234'], [1234567.89, '+1.2M'],
  ] as const)('檢視日格分位時 %s 不把取整值誤當成精確值', (amount, label) => {
    expect(fmtCompactMoney(amount, true)).toBe(label);
    expect(label.length).toBeLessThanOrEqual(7);
  });

  it('小額直接顯示整數，帶正負號', () => {
    expect(fmtCompactMoney(64)).toBe('+64');
    expect(fmtCompactMoney(-120)).toBe('-120');
    expect(fmtCompactMoney(0)).toBe('0');
    expect(fmtMoney(0)).toBe('$0');
    expect(fmtMoneyExact(-0)).toBe('$0.00');
  });

  it('五位數以上改用 k，避免撐爆 40px 的日曆格', () => {
    expect(fmtCompactMoney(12000)).toBe('+12k');
    expect(fmtCompactMoney(-12300)).toBe('-12.3k');
    expect(fmtCompactMoney(123000)).toBe('+123k');
  });

  it('非零的小額保留到分，不會把盈虧誤認成持平', () => {
    expect(fmtCompactMoney(0.01)).toBe('+0.01');
    expect(fmtCompactMoney(-0.49)).toBe('-0.49');
    expect(fmtMoney(0.01)).toBe('+$0.01');
    expect(fmtMoney(-0.49)).toBe('-$0.49');
  });

  it.each([
    [9999.5, '+10k'], [-999_999.99, '-1M'], [1_234_567, '+1.2M'],
    [-12_345_678, '-12.3M'], [1_234_567_890, '+1.2B'], [1e12, '+1T'], [1e15, '+1e15'],
  ] as const)('大額 %s 保留正負號，限制為六個字元以內', (value, expected) => {
    const result = fmtCompactMoney(value);
    expect(result).toBe(expected);
    expect(result.length).toBeLessThanOrEqual(6);
  });

  it('四位數仍完整顯示（日曆格放得下）', () => {
    expect(fmtCompactMoney(1234)).toBe('+1234');
    expect(fmtCompactMoney(-9999)).toBe('-9999');
  });
});

describe('fmtShortDate / fmtFullDate', () => {
  beforeAll(() => setTodayForTesting(new Date(2026, 10, 14)));
  afterAll(() => setTodayForTesting(null));

  it('同年省略年份（EN 與中文）', () => {
    expect(fmtShortDate('2026-07-22', 'en')).toBe('Jul 22');
    expect(fmtShortDate('2026-07-22', 'zh')).toBe('7/22');
  });

  it('跨年補上年份，與 fmtFullDate 同寫法（EN 與中文）', () => {
    expect(fmtShortDate('2025-07-22', 'en')).toBe('Jul 22, 2025');
    expect(fmtShortDate('2025-07-22', 'zh')).toBe('2025/7/22');
    expect(fmtShortDate('2027-01-02', 'en')).toBe('Jan 2, 2027');
  });
});

describe('fmtBalance', () => {
  it('餘額不帶正號，負數保留負號', () => {
    expect(fmtBalance(50345)).toBe('$50,345');
    expect(fmtBalance(0)).toBe('$0');
    expect(fmtBalance(-56)).toBe('-$56');
  });
});

describe('fmtSummary', () => {
  it('預設彙總取整，打開分位時補齊小數，存量不加正號', () => {
    expect(fmtSummary(2600.5, false)).toBe('+$2,601');
    expect(fmtSummary(2600.5, true)).toBe('+$2,600.50');
    expect(fmtSummary(652600.5, true, 'balance')).toBe('$652,600.50');
    expect(fmtSummary(-650.75, true)).toBe('-$650.75');
    expect(fmtSummary(0, true)).toBe('$0.00');
    expect(fmtSummary(10, true, 'average')).toBe('$10.00');
    expect(fmtSummary(10, false, 'average')).toBe('$10.0');
    expect(fmtSummary(2.55, false, 'average')).toBe('$2.6');
  });

  it('小數餘額與平均不會取整成零，期望值不足一分仍能判讀正負', () => {
    expect(fmtSummary(-0.01, false, 'balance')).toBe('-$0.01');
    expect(fmtSummary(0.01, false, 'average')).toBe('$0.01');
    expect(fmtSummary(0.003, true)).toBe('+<$0.01');
    expect(fmtSummary(-0.001, false)).toBe('-<$0.01');
  });
});
