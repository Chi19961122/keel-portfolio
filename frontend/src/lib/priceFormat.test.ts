import { describe, expect, it } from 'vitest';
import { INSTRUMENTS, findInstrument } from './instruments';
import { DEFAULT_PRICE_DECIMALS, fmtPrice, fmtPriceBySymbol, priceDecimals } from './priceFormat';

describe('priceDecimals', () => {
  it('由 tickSize 推導位數', () => {
    expect(priceDecimals(1)).toBe(0); // YM / MYM 報價是整數點
    expect(priceDecimals(0.25)).toBe(2); // MNQ / MES
    expect(priceDecimals(0.1)).toBe(1); // MGC / M2K
    expect(priceDecimals(0.01)).toBe(2); // MCL
    expect(priceDecimals(0.005)).toBe(3); // SIL
    expect(priceDecimals(0.0001)).toBe(4); // M6E
    expect(priceDecimals(0.00005)).toBe(5); // 6E
  });

  it('無效或缺漏的 tickSize 退回預設位數', () => {
    expect(priceDecimals(null)).toBe(DEFAULT_PRICE_DECIMALS);
    expect(priceDecimals(undefined)).toBe(DEFAULT_PRICE_DECIMALS);
    expect(priceDecimals(0)).toBe(DEFAULT_PRICE_DECIMALS);
    expect(priceDecimals(-1)).toBe(DEFAULT_PRICE_DECIMALS);
    expect(priceDecimals(Number.NaN)).toBe(DEFAULT_PRICE_DECIMALS);
  });
});

describe('fmtPrice', () => {
  it('M6E 的 1.1000 與 1.1010 顯示得出來不同（走查回報的原始症狀）', () => {
    // 修改前兩者都印「1.10」，看起來進出場同價卻賺了 13 塊。
    const m6e = findInstrument('M6E');
    expect(fmtPrice(1.1, m6e)).toBe('1.1000');
    expect(fmtPrice(1.101, m6e)).toBe('1.1010');
    expect(fmtPrice(1.1, m6e)).not.toBe(fmtPrice(1.101, m6e));
  });

  it('指數商品維持兩位（不因這次改動而變樣）', () => {
    expect(fmtPrice(18500.25, findInstrument('MNQ'))).toBe('18500.25');
    expect(fmtPrice(5000, findInstrument('MES'))).toBe('5000.00');
  });

  it('tickSize 為 1 的商品顯示整數', () => {
    expect(fmtPrice(44150, findInstrument('MYM'))).toBe('44150');
  });

  it('資料本身位數較多時不隱藏（少顯示位數正是本次要修的 bug）', () => {
    // MYM 的 tick 是 1，但若真的記了 44150.5，不能四捨五入成 44151 讓人以為記錯。
    expect(fmtPrice(44150.5, findInstrument('MYM'))).toBe('44150.5');
    expect(fmtPrice(18500.125, findInstrument('MNQ'))).toBe('18500.125');
  });

  // 這組的輸入刻意是「帶浮點雜訊的實際值」而不是乾淨值。
  // 原本的測試全用乾淨值（1.1、44150.5），所以 239 條全綠卻漏掉這個回歸：
  // decimalsOf 把 String(73.85000000000001) 的 14 位小數當成「資料真的有的位數」，
  // 於是 toFixed(8) 印出 73.85000000，同一欄出現三種格式。
  it('浮點雜訊不得被當成有效位數（R1 回歸）', () => {
    expect(fmtPrice(73.85000000000001, findInstrument('MCL'))).toBe('73.85');
    expect(fmtPrice(74.07000000000001, findInstrument('MCL'))).toBe('74.07');
    expect(fmtPrice(2483.1000000000004, findInstrument('MGC'))).toBe('2483.1');
  });

  it('消雜訊不得誤傷真實的小數（44150.5 的 .5 必須留著）', () => {
    // 「不要把資料裡真的有的位數藏起來」這個原意仍要成立，否則就是把回歸修成另一個 bug。
    expect(fmtPrice(44150.5, findInstrument('MYM'))).toBe('44150.5');
    expect(fmtPrice(1.101, findInstrument('M6E'))).toBe('1.1010');
  });

  it('查無商品規格時退回兩位（沿用改動前行為，不讓未知商品突然變樣）', () => {
    expect(fmtPrice(123.456, undefined)).toBe('123.456');
    expect(fmtPrice(123.4, undefined)).toBe('123.40');
    expect(fmtPrice(123, null)).toBe('123.00');
  });

  it('非有限數不會印出 NaN', () => {
    expect(fmtPrice(Number.NaN, findInstrument('MNQ'))).toBe('—');
    expect(fmtPrice(Number.POSITIVE_INFINITY, null)).toBe('—');
  });
});

describe('fmtPriceBySymbol', () => {
  it('用預設 instruments 查得到', () => {
    expect(fmtPriceBySymbol(1.101, 'M6E')).toBe('1.1010');
    expect(fmtPriceBySymbol(1.101, 'm6e')).toBe('1.1010'); // 不分大小寫
  });

  it('API 模式傳入的 instruments 才是權威值', () => {
    // 後端若把某商品的 tickSize 改了，顯示要跟著改，不能吃本地常數。
    const fromApi = [{ symbol: 'MNQ', name: 'x', pointValue: 2, tickSize: 0.001, roundTripFee: 1 }];
    expect(fmtPriceBySymbol(1.5, 'MNQ', fromApi)).toBe('1.500');
    expect(fmtPriceBySymbol(1.5, 'MNQ')).toBe('1.50');
  });

  it('查無代號時退回預設位數，不丟例外', () => {
    expect(fmtPriceBySymbol(1.5, 'NOT_A_SYMBOL')).toBe('1.50');
    expect(fmtPriceBySymbol(1.5, '')).toBe('1.50');
  });

  it('全部內建商品都有合法 tickSize（推導位數不會退回預設）', () => {
    for (const inst of INSTRUMENTS) {
      expect(inst.tickSize, `${inst.symbol} 的 tickSize`).toBeGreaterThan(0);
    }
  });
});

it('科學記號的尾數也算入小數位數，相鄰第八位報價可分辨', () => {
  expect(fmtPrice(0.00000012)).toBe('0.00000012');
  expect(fmtPrice(0.00000013)).toBe('0.00000013');
});
