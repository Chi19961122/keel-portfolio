import { describe, expect, it } from 'vitest';
import { makeTrade } from '@/test/factories';
import { mapImportRows, initialDestinations } from './tradeImport';
import { parseCsvReport } from './csv';

const csv = [
  'Date,Symbol,Side,Entry,Exit,Qty,AccountId',
  '2026-07-08,NQ,short,22346,22336.75,1,a',
  '2026-07-08,NQ,Short,22346,22336.75,1,a',
  '2026-07-08,NQ,short,22346,22336.75,1,b',
].join('\n');

describe('帳戶對應與疑似重複檢查', () => {
  it('保留已辨識目的地，多來源中未知帳戶不可靜默合併', () => {
    expect(initialDestinations(['a', 'b'], ['a', 'c'], 'a')).toEqual(new Map([['a', 'a'], ['b', '']]));
    expect(initialDestinations([''], ['a', 'c'], 'c')).toEqual(new Map([['', 'c']]));
    expect(initialDestinations(['a'], ['a', 'c'], 'c')).toEqual(new Map([['a', 'a']]));
  });

  it('依映射後的目的帳戶檢查檔內重複，另比對既有交易與實際時間', () => {
    const { rows } = parseCsvReport(csv);
    const mapping = new Map([['a', 'a'], ['b', 'c']]);
    const existing = makeTrade({ ...rows[0].input, accountId: 'c' });
    const preview = mapImportRows(rows, mapping, [existing]);
    expect(preview.map((row) => row.duplicate)).toEqual([false, true, true]);
    expect(preview.map((row) => row.input.destinationAccountId)).toEqual(['a', 'a', 'c']);
    expect(mapImportRows(rows, mapping, []).map((row) => row.duplicate)).toEqual([false, true, false]);
    mapping.set('b', 'a');
    expect(mapImportRows(rows, mapping, []).map((row) => row.duplicate)).toEqual([false, true, true]);
    rows[1].input.openedAt = '2026-07-08T08:00:00Z';
    rows[0].input.openedAt = '2026-07-08T09:00:00Z';
    expect(mapImportRows(rows, mapping, [])[1].duplicate).toBe(false);
  });
});

it('以微秒比對同一時刻，拒絕平倉早於開倉的列', () => {
  const { rows, errors } = parseCsvReport([
    'Date,Symbol,Side,Entry,Exit,Qty,AccountId,OpenedAt,ClosedAt',
    ...['09:00:00.123451Z', '09:00:00.123452Z', '17:00:00.123451+08:00', '09:00:00.123449Z']
      .map((close) => '2026-07-08,NQ,short,22346,22336.75,1,a,2026-07-08T09:00:00.123450Z,2026-07-08T' + close),
  ].join('\n'));
  const preview = mapImportRows(rows, new Map([['a', 'a']]), []);
  expect(preview.map((row) => row.duplicate)).toEqual([false, false, true]);
  expect(errors).toEqual([{ line: 5, reason: 'time' }]);
});

describe('只有部分進出場時間時查重', () => {
  const mapping = new Map([['a', 'a']]);
  const { rows: [row] } = parseCsvReport(csv);
  const open = '2026-07-08T09:00:00.123451Z';
  const sameOpen = '2026-07-08T17:00:00.123451+08:00';
  const later = '2026-07-08T09:00:00.123452Z';
  const close = '2026-07-08T09:05:00Z';
  const nextClose = '2026-07-08T09:06:00Z';

  it.each([
    [open, close, sameOpen, undefined, true],
    [open, close, undefined, close, true],
    [open, undefined, undefined, close, true],
    [open, close, later, undefined, false],
    [open, close, undefined, nextClose, false],
    [open, close, sameOpen, nextClose, false],
    [open, close, later, close, false],
  ] as const)('順序互換結果一致，開倉 %s 平倉 %s 對 %s %s', (a, b, c, d, expected) => {
    const first = { ...row, input: { ...row.input, openedAt: a, closedAt: b } };
    const second = { ...row, input: { ...row.input, openedAt: c, closedAt: d } };
    for (const [one, two] of [[first, second], [second, first]]) {
      expect(mapImportRows([one, two], mapping, [])[1].duplicate).toBe(expected);
      expect(mapImportRows([two], mapping, [makeTrade({ ...one.input, accountId: 'a' })])[0].duplicate).toBe(expected);
    }
  });

  it('不同紀錄的開倉和平倉時間不能拼成同一筆', () => {
    const inputs = [[open, close], [later, nextClose], [open, nextClose]];
    const report = inputs.map(([openedAt, closedAt]) => ({ ...row, input: { ...row.input, openedAt, closedAt } }));
    expect(mapImportRows(report, mapping, []).map((item) => item.duplicate)).toEqual([false, false, false]);
  });
});
