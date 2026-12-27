import { parseTradeDecimal, parseTradeQuantity, type TradeFormInput } from './tradeForm';
import { parseTradeSide, validTradePeriod, type ImportReport, type ImportIssue } from './tradeImport';
import { findInstrument } from './instruments';
import { toISODate } from './today';

/**
 * 「貼上智慧匯入」解析器：把券商報表複製出來的表格文字解析成新增交易輸入。
 *
 * 支援直式報表（Details 可省略）及 Tab 分欄的試算表列，兩者均可含表頭：
 *   Broker / Account Name / Instrument / Open time / Close time /
 *   Side / Quantity / Entry Price / Exit Price / Net P&L / Charges / [Tags…]
 *
 * 淨損益處理：報表常以不帶負號的金額呈現虧損（以顏色區分），
 * 故「方向（正負）」由 進出場價差×方向 推導、「金額」取貼上的 Net P&L；
 * 若貼上值本身帶負號或括號則直接視為虧損。
 */

// 表頭標籤（會從第一段開頭剝除；比對時忽略大小寫）。
const HEADER_LABELS = [
    'trades',
    'broker',
    'account name',
    'instrument',
    'open time',
    'close time',
    'side',
    'quantity',
    'entry price',
    'exit price',
    'net p&l',
    'charges',
    'tags',
];

/** 解析金額：去 $ 與千分位；支援 `-` 前綴與 `(1,234.00)` 括號負值。null 代表非金額。 */
export function parseMoney(raw: string, scale: 2 | 8 = 2): number | null {
  const text = raw.trim();
  const parens = text.startsWith('(') && text.endsWith(')');
  const value = parens ? text.slice(1, -1).trim() : text;
  const parts = /^(?:([+-])?\$?|\$([+-]))\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)$/.exec(value);
  if (!parts || (parens && (parts[1] || parts[2]))) return null;
  const sign = parens || (parts[1] ?? parts[2]) === '-' ? '-' : '';
  return parseTradeDecimal(sign + parts[3].replaceAll(',', ''), scale);
}

/** 券商輸入為當地時間。驗證轉換後各欄，避免不存在的日曆或夏令時間被挪到下一天。 */
export function parseReportDateTime(raw: string): Date | null {
  const m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})\s+(上午|下午|AM|PM)?\s*(\d{1,2}):(\d{2}):(\d{2})\s*(上午|下午|AM|PM)?$/i.exec(raw.trim());
  if (!m) return null;
  const [, y, mo, d, mer1, h, mi, se, mer2] = m;
  const period = (mer1 ?? mer2 ?? '').toUpperCase();
  let hour = Number(h);
  if ((mer1 && mer2) || (period && (hour < 1 || hour > 12)) || hour > 23 || +mi > 59 || +se > 59) return null;
  if (period) hour = hour % 12 + (period === '下午' || period === 'PM' ? 12 : 0);
  const date = new Date(+y, +mo - 1, +d, hour, +mi, +se);
  return date.getFullYear() === +y && date.getMonth() === +mo - 1 && date.getDate() === +d && date.getHours() === hour
    ? date : null;
}

type SourceLine = { value: string; line: number };

function parseRecord(lines: SourceLine[], report: ImportReport) {
  const error = (index: number, reason: ImportIssue) => {
    report.errors.push({ line: lines[index]?.line ?? lines[0].line, reason });
  };
  const fields = lines.map((entry) => entry.value);
  if (lines.length < 11 || !fields[0] || !fields[1]) return error(0, 'row');
  const opened = parseReportDateTime(fields[3]);
  const closed = parseReportDateTime(fields[4]);
  const side = parseTradeSide(fields[5]);
  const qty = parseTradeQuantity(fields[6]);
  const entry = parseMoney(fields[7], 8);
  const exit = parseMoney(fields[8], 8);
  const amount = parseMoney(fields[9]);
  const charges = parseMoney(fields[10]);
  const raw = fields[2].toUpperCase();
  const sym = findInstrument(raw)?.symbol ?? raw;
  if (!sym || sym.length > 32) return error(2, 'sym');
  if (!opened) return error(3, 'time');
  if (!closed || !validTradePeriod(opened.toISOString(), closed.toISOString())) return error(4, 'time');
  if (!side) return error(5, 'side');
  if (!qty) return error(6, 'qty');
  if (!entry || entry < 0) return error(7, 'price');
  if (!exit || exit < 0) return error(8, 'price');
  if (amount == null) return error(9, 'pnl');
  if (charges == null || charges < 0) return error(10, 'charges');
  const diff = side === 'Long' ? exit - entry : entry - exit;
  const pnl = amount > 0 && diff < 0 && !fields[9].includes('+') ? -amount : amount;
  const tags = fields.slice(11).flatMap((field) => field.split(/[,;]/)).map((tag) => tag.trim()).filter(Boolean);
  report.rows.push({
    line: lines[0].line,
    source: fields[0] + ' · ' + fields[1],
    input: {
      sym, side, entry, exit, qty, date: toISODate(opened), tags,
      pnl, charges, openedAt: opened.toISOString(), closedAt: closed.toISOString(),
    },
  });
}

const TABLE_FIELDS = HEADER_LABELS.slice(1); // 最後一欄 Tags 可省略
const DATE_PREFIX = /^\d{4}[/-]\d{1,2}[/-]\d{1,2}(?:\s|T)/;

// 即使開、平倉時間都抄錯，仍可用其後的方向、口數及價格辨識交易邊界，讓錯誤留在該筆。
function looksLikeRecord(lines: SourceLine[], start: number): boolean {
  const opened = DATE_PREFIX.test(lines[start + 3]?.value ?? '');
  const closed = DATE_PREFIX.test(lines[start + 4]?.value ?? '');
  if (opened && closed) return true;
  if (!parseTradeSide(lines[start + 5]?.value ?? '')) return false;
  return opened || closed || (!!parseTradeQuantity(lines[start + 6]?.value ?? '')
    && parseMoney(lines[start + 7]?.value ?? '', 8) !== null
    && parseMoney(lines[start + 8]?.value ?? '', 8) !== null);
}

function parseVertical(lines: SourceLine[], report: ImportReport) {
  let start = 0;
  for (let next = 0; next < lines.length; next++) {
    const name = lines[next].value.toLowerCase();
    const header = name === 'broker' && lines[next + 1]?.value.toLowerCase() === 'account name';
    const title = name === 'trades' && (next === 0 || lines[next + 1]?.value.toLowerCase() === 'broker');
    if (header || (title && !looksLikeRecord(lines, next))) {
      if (next > start) parseRecord(lines.slice(start, next), report);
      start = next;
      for (const label of HEADER_LABELS) {
        if (lines[start]?.value.toLowerCase() === label) start++;
      }
      next = start - 1;
    } else if (next > start && looksLikeRecord(lines, next)) {
      parseRecord(lines.slice(start, next), report);
      start = next;
    }
  }
  if (start < lines.length) parseRecord(lines.slice(start), report);
}

/** 複製試算表時每行一筆。保留空欄，避免缺值導致價格、損益及手續費往前錯一格。 */
function parseTable(lines: SourceLine[], report: ImportReport) {
  let columns: number[] | undefined;
  let width = TABLE_FIELDS.length;
  for (const { value, line } of lines) {
    if (!value.includes('\t') && /^(trades|details)$/i.test(value.trim())) continue;
    const cells = value.split('\t').map((cell) => cell.trim());
    if (cells.at(-1)?.toLowerCase() === 'details') cells.pop();
    const names = cells.map((cell) => cell.toLowerCase());
    if (names.filter((name) => TABLE_FIELDS.includes(name)).length >= 3) {
      columns = TABLE_FIELDS.map((field) => names.indexOf(field));
      width = cells.length;
      if (columns.slice(0, -1).includes(-1) || TABLE_FIELDS.some((name) => names.indexOf(name) !== names.lastIndexOf(name))) {
        report.errors.push({ line, reason: 'header' });
        return;
      }
      continue;
    }
    if (cells.length < TABLE_FIELDS.length - 1 || cells.slice(width).some(Boolean)) {
      report.errors.push({ line, reason: 'row' });
      continue;
    }
    const ordered = columns ? columns.map((index) => cells[index] ?? '') : cells;
    parseRecord(ordered.map((cell) => ({ value: cell, line })), report);
  }
}

export function parsePasteReport(text: string): ImportReport {
  const report: ImportReport = { rows: [], errors: [] };
  const lines = text.split(/\r\n?|\n/).map((value, i) => ({ value, line: i + 1 })).filter(({ value }) => value.trim());
  if (lines.some(({ value }) => value.trim().split('\t').length >= 3)) {
    parseTable(lines, report);
    return report;
  }

  let chunk: SourceLine[] = [];
  for (const { value, line } of lines) {
    if (value.trim().toLowerCase() === 'details') {
      parseVertical(chunk, report);
      chunk = [];
    } else chunk.push({ value: value.trim(), line });
  }
  parseVertical(chunk, report);
  return report;
}

export function parsePastedTrades(text: string): TradeFormInput[] {
  return parsePasteReport(text).rows.map(({ input }) => input);
}
