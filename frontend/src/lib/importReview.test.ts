import { describe, expect, it } from 'vitest';
import { parseCsvReport } from './csv';
import { INSTRUMENTS } from './instruments';
import { mapImportRows } from './tradeImport';
import { ApiValidationError } from './apiError';
import { importFailure, priceImport, reviewSelection, type Selection } from './importReview';

function review(raw: string[]) {
  const { rows, errors } = parseCsvReport([
    'Date,Symbol,Side,Entry,Exit,Qty,PnL,Charges,PnLSource',
    ...raw.map((fields) => '2026-06-12,' + fields),
  ].join('\n'));
  expect(errors).toEqual([]);
  const priced = priceImport({ rows, errors }, INSTRUMENTS);
  expect(priced.errors).toEqual([]);
  return mapImportRows(priced.rows, new Map([['', 'a']]), []);
}

describe('匯入確認的勾選範圍', () => {
  it('核對試算、既有淨額、舊帳載、零手續費、未知費用與無合約乘數', () => {
    const rows = review([
      'NQ,long,100,110,1,,,',
      'MNQ,short,10,12,1,-5.98,1.98,provided',
      'ES,short,100,98,3,300,,',
      'CL,short,201,199,2,4000,0,calculated',
      'FOO,long,1,2,1,,,',
      'BAR,long,1,2,1,5.23,0,provided',
    ]);
    expect(rows[0]).toMatchObject({ pnl: 195.72, charges: 4.28, gross: 200 });
    expect(rows[1].gross).toBeNull();
    expect(rows.map((row) => row.basis)).toEqual(['calculated', 'provided', 'legacy', 'restored', 'estimated', 'provided']);
    expect(reviewSelection(rows, new Map())).toMatchObject({
      pnl: 4495.97, fees: 6.26, missingFees: 2, legacy: 1, estimated: ['FOO'], duplicates: 0, unmapped: 0,
    });
    expect(reviewSelection(rows, new Map([[4, false], [6, false]]))).toMatchObject({
      pnl: 4194.97, fees: 6.26, missingFees: 0, legacy: 0, estimated: [],
    });
  });

  it('只合計勾選的列，重複預設略過，跨頁決定仍採原始行號', () => {
    const rows = review([...Array.from({ length: 52 }, (_, i) => 'NQ,long,1,' + (i + 2) + ',1,0.10,0.01,provided'),
      'NQ,long,1,2,1,0.10,0.01,provided']);
    const choices: Selection = new Map([[2, false], [27, false], [54, true]]);
    const result = reviewSelection(rows, choices);
    expect(result.duplicates).toBe(1);
    expect(result.selectedDuplicates).toBe(1);
    expect(reviewSelection(rows, new Map()).selectedDuplicates).toBe(0);
    expect(result.selected).toHaveLength(51);
    expect(result.selected.at(-1)?.line).toBe(54);
    expect(result).toMatchObject({ pnl: 5.1, fees: 0.51 });
    expect(reviewSelection(rows, new Map()).selected).toHaveLength(52);
  });

  it('零筆與打平可區分，無對應帳戶只統計仍勾選的列', () => {
    const rows = review(['NQ,long,1,2,1,0.3,0,', 'NQ,short,1,2,1,-0.2,0,', 'NQ,long,1,3,1,-0.1,0,']);
    rows[0].input.destinationAccountId = '';
    expect(reviewSelection(rows, new Map())).toMatchObject({ pnl: 0, unmapped: 1, fees: 0 });
    const none = reviewSelection(rows, new Map(rows.map(({ line }) => [line, false])));
    expect(none).toMatchObject({ pnl: null, fees: null, selected: [], unmapped: 0 });
    expect(reviewSelection(review(['NQ,long,1,2,1,3,,']), new Map())).toMatchObject({ fees: null, missingFees: 1 });
  });
});
it('只有勾選的有效資料會送出，伺服器索引由提交快照對回原始行號', () => {
  const rows = [{ line: 12 }, { line: 37 }];
  expect(importFailure(new ApiValidationError(400, { 'Trades[1].Pnl': ['請核對損益'] }, ''), rows))
    .toEqual({ line: 37, reason: '請核對損益' });
  for (const key of ['Trades[2].Pnl', 'RequestId', 'Unknown[0].Qty']) {
    expect(importFailure(new ApiValidationError(400, { [key]: ['欄位'] }, ''), rows)).toBeNull();
  }
  expect(importFailure(new Error('server unavailable'), rows)).toBeNull();
});
