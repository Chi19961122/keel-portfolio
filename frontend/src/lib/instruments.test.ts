import { describe, expect, it } from 'vitest';
import { findInstrument, normalizeSymbolCandidates } from './instruments';

/**
 * 與後端 `SymbolTextTests`（`backend/tests/Chi.TradeLog.Tests/Common/SymbolTextTests.cs`）
 * 內容相同的鏡射測試表：同樣的輸入、同樣的期望輸出，驗證前後端代號正規化不會分歧。
 */
describe('findInstrument（真實券商代號寫法的正規化）', () => {
  it.each([
    ['MNQ', 'MNQ'],
    ['MNQU6', 'MNQ'],
    ['MNQ 09-26', 'MNQ'],
    ['/MNQ', 'MNQ'],
    ['/MNQU6', 'MNQ'],
    ['M6E', 'M6E'],
    ['6E', '6E'],
    ['CL', 'CL'],
    ['MESZ25', 'MES'],
    ['MGCQ6', 'MGC'],
    ['AAPL', undefined],
    ['MNQX', undefined],
  ])('%s → %s', (raw, expectedSymbol) => {
    expect(findInstrument(raw)?.symbol).toBe(expectedSymbol);
  });

  it('打錯字 MNQX 不應該被救成 MNQ（差一個字母是打錯字，不是合約月份碼）', () => {
    expect(normalizeSymbolCandidates('MNQX')).not.toContain('MNQ');
  });

  it('MNQ 結尾的 Q 是月份字母但後面沒有數字，不該被剝成 MN', () => {
    expect(normalizeSymbolCandidates('MNQ')).not.toContain('MN');
  });

  it('候選清單把原樣（未正規化）的大寫形式放最前面', () => {
    expect(normalizeSymbolCandidates('mnq')[0]).toBe('MNQ');
  });
});
