import type { Instrument } from '@/types/trade';
import { findInstrument } from './instruments';
import { addPnl } from './outcomes';
import { computeTradeFields } from './tradeForm';
import { ApiValidationError } from './apiError';
import type { ImportReport, ImportRow, MappedTrade } from './tradeImport';

export type Selection = ReadonlyMap<number, boolean>;
type Basis = 'calculated' | 'provided' | 'restored' | 'legacy' | 'estimated';

function priceRow(row: ImportRow, instruments: Instrument[]) {
  const { input } = row;
  const instrument = findInstrument(input.sym, instruments);
  const { pnl, charges, grossPnl, amountIssue } = computeTradeFields(input, instrument);
  if (amountIssue) return null;
  // CSV 中標為 calculated 的金額沿用匯出當時的值，和本次依商品規格試算有別。
  const basis: Basis = input.pnl == null ? (instrument ? 'calculated' : 'estimated')
    : input.pnlSource === 'legacy' ? 'legacy' : input.pnlSource === 'calculated' ? 'restored' : 'provided';
  return { ...row, instrument, pnl, charges, basis, gross: input.pnl == null ? grossPnl : null };
}

type PricedInput = NonNullable<ReturnType<typeof priceRow>>;
export type PricedRow = PricedInput & { input: MappedTrade; duplicate: boolean };

/** 先計價再查重。無法儲存的列不應占掉後面同價位、已提供淨額的有效交易。 */
export function priceImport(report: ImportReport, instruments: Instrument[]) {
  const rows: PricedInput[] = [];
  const errors = [...report.errors];
  for (const item of report.rows) {
    const row = priceRow(item, instruments);
    if (row) rows.push(row);
    else errors.push({ line: item.line, reason: 'amount' });
  }
  return { rows, errors: errors.sort((a, b) => a.line - b.line) };
}

/** API 索引只計入送出的列。還原檔案行號，錯誤內容沿用後端訊息。 */
export function importFailure(error: unknown, sent: Pick<ImportRow, 'line'>[]) {
  if (!(error instanceof ApiValidationError) || error.status !== 400) return null;
  for (const [key, messages] of Object.entries(error.errors)) {
    const match = /^trades\[(\d+)\](?:\.|$)/i.exec(key);
    const item = match && sent[Number(match[1])];
    if (item && messages[0]) return { line: item.line, reason: messages[0] };
  }
  return null;
}

/** 未表態的列預設略過疑似重複。只有清楚勾回疑似重複時才可越過預設。 */
export function included(row: PricedRow, selection: Selection) {
  return selection.get(row.line) ?? !row.duplicate;
}

/** 合計和送出的清單共用所有頁面的勾選。缺少費用與已知為零、未勾選與持平分開。 */
export function reviewSelection(rows: PricedRow[], selection: Selection) {
  const selected: PricedRow[] = [];
  let pnl = 0;
  let fees = 0;
  let missingFees = 0;
  let legacy = 0;
  let duplicates = 0;
  let selectedDuplicates = 0;
  let unmapped = 0;
  const estimated = new Set<string>();
  for (const row of rows) {
    if (row.duplicate) duplicates++;
    if (!included(row, selection)) continue;
    selected.push(row);
    if (row.duplicate) selectedDuplicates++;
    pnl = addPnl(pnl, row.pnl);
    if (row.charges == null) missingFees++;
    else fees = addPnl(fees, row.charges);
    if (row.basis === 'legacy') legacy++;
    if (row.basis === 'estimated') estimated.add(row.input.sym);
    if (!row.input.destinationAccountId) unmapped++;
  }
  return {
    selected, duplicates, selectedDuplicates, unmapped, legacy, missingFees, estimated: [...estimated],
    pnl: selected.length ? pnl : null,
    fees: selected.length > missingFees ? fees : null,
  };
}

export type Review = ReturnType<typeof reviewSelection>;
