import { describe, expect, it } from 'vitest';
import { parseCsvReport, tradesToCsv } from './csv';
import { findInstrument } from './instruments';
import { parseMoney, parsePasteReport, parsePastedTrades, parseReportDateTime } from './pasteImport';
import { buildMockTrade, computeTradeFields } from './tradeForm';

// 純合成報表。價格按各合約的最小跳動單位設計，淨額已扣除表內列出的模擬費用。
// 有些報表省略負號，需用買賣方向和價差還原。明示負號與括號的格式也要保留。
const headings = [
  'Broker', 'Account Name', 'Instrument', 'Open time', 'Close time', 'Side',
  'Quantity', 'Entry Price', 'Exit Price', 'Net P&L', 'Charges', 'Tags',
];
const broker = 'Fictional Exchange';
const account = 'DEMO...-PAPER';
const records = [
  [broker, account, 'GC', '2032/4/7 下午1:12:09', '2032/4/7 下午1:50:49',
    'long', '3', '$3,541.20', '$3,544.70', '$1,040.25', '$9.75'],
  [broker, account, 'MGC', '2032/4/7 下午2:06:15', '2032/4/7 下午2:17:51',
    'long', '3', '$3,549.10', '$3,547.40', '$55.50', '$4.50'],
  [broker, account, 'MYM', '2032/4/7 3:11:30 PM', '2032/4/7 3:43:56 PM',
    'long', '6', '$41,721.00', '$41,742.00', '$55.50', '$7.50'],
  [broker, account, 'CL', '2032/4/7 PM 4:06:21', '2032/4/7 PM 4:29:12',
    'long', '4', '$74.48', '$74.45', '-$133.00', '$13.00'],
  [broker, account, 'MCL', '2032/4/7 17:11:34', '2032/4/7 17:23:01',
    'long', '3', '$74.35', '$74.16', '($60.75)', '$3.75'],
];

const vertical = (row: string[]) => row.join('\n');
const sample = ['Trades', ...headings, ...records.flatMap(row => [...row, '', 'Details'])].join('\n');

describe('parsePastedTrades（合成報表）', () => {
  const rows = parsePastedTrades(sample);

  it('依照報表順序保留商品、方向、口數和本地日期', () => {
    expect(rows).toHaveLength(5);
    expect(rows.map(r => r.sym)).toEqual(['GC', 'MGC', 'MYM', 'CL', 'MCL']);
    expect(rows.every(r => r.side === 'Long')).toBe(true);
    expect(rows.every(r => r.date === '2032-04-07')).toBe(true);
    expect(rows.map(r => r.qty)).toEqual([3, 3, 6, 4, 3]);
  });

  it('省略負號時依方向還原損失，已帶負號與括號的淨額不再翻轉', () => {
    expect(rows.map(r => r.pnl)).toEqual([1040.25, -55.50, 55.50, -133, -60.75]);
    for (const row of rows) {
      const contract = findInstrument(row.sym)!;
      const movement = row.side === 'Long' ? row.exit - row.entry : row.entry - row.exit;
      const expected = movement * row.qty * contract.pointValue - row.charges!;
      expect(row.pnl).toBeCloseTo(expected, 8);
    }
  });

  it('解析手續費與本地時間，保留秒數', () => {
    expect(rows[0].charges).toBe(9.75);
    const opened = new Date(rows[0].openedAt!);
    expect([opened.getHours(), opened.getMinutes(), opened.getSeconds()]).toEqual([13, 12, 9]);
  });

  it('保留已扣費的報表淨額，持倉 38 分 40 秒四捨五入', () => {
    const result = computeTradeFields(rows[0], findInstrument(rows[0].sym));
    expect(result.pnl).toBe(1040.25);
    expect(result.holdingMinutes).toBe(39);
  });

  it('原表沒有策略時，不補上額外標籤', () => {
    expect(rows[0].tags).toEqual([]);
  });
});

describe('parsePastedTrades（容錯）', () => {
  it('空白或無法辨識的資料回傳空陣列', () => {
    expect(parsePastedTrades('')).toEqual([]);
    expect(parsePastedTrades('hello\nworld')).toEqual([]);
  });

  it('跳過損壞的區塊並保留有效的空單', () => {
    const row = ['Example Sandbox', 'DEMO...-SHORT', 'M2K', '2032/6/3 上午9:08:27', '2032/6/3 上午9:36:03',
      'short', '7', '$2,230.20', '$2,226.40', '$124.25', '$8.75'];
    const rows = parsePastedTrades([...row, '', 'Details', 'broken', 'chunk'].join('\n'));
    expect(rows).toHaveLength(1);
    expect(rows[0].side).toBe('Short');
    expect(rows[0].pnl).toBe(124.25);
  });

  it('空單出場價格較高時，將未帶負號的淨額還原為負數', () => {
    const row = [broker, account, 'MCL', '2032/6/3 上午10:07:50', '2032/6/3 上午10:44:28',
      'short', '4', '$80.25', '$80.31', '$29.00', '$5.00'];
    expect(parsePastedTrades(vertical(row))[0].pnl).toBe(-29);
  });
});

describe('parsePastedTrades（合約代號正規化）', () => {
  // 進出場同價，故所有規格的淨額都等於負的手續費。
  const chunkWithSymbol = (symbol: string) => vertical([
    broker, account, symbol, '2032/5/5 下午5:12:24', '2032/5/5 下午5:29:37',
    'long', '1', '$3,501.20', '$3,501.20', '-$1.25', '$1.25',
  ]);

  it.each([
    ['MGCQ2', 'MGC'], // 月份碼與一位年份
    ['mgcq2', 'MGC'], // 大小寫
    ['MGCQ32', 'MGC'], // 月份碼與兩位年份
    ['MGC 08-32', 'MGC'], // 日期後綴含空格
    ['/MGC', 'MGC'], // 交易平台前綴
    ['MGC', 'MGC'],
    ['GC', 'GC'],
    ['MGCX', 'MGCX'], // 缺年份的未知代號，保留原樣
  ])('%s → %s', (raw, expected) => {
    const [row] = parsePastedTrades(chunkWithSymbol(raw));
    expect(row?.sym).toBe(expected);
  });
});

describe('parseMoney', () => {
  it('支援貨幣符號、千分位、負號與括號', () => {
    expect(parseMoney('$43,210.00')).toBe(43210);
    expect(parseMoney('-$218.75')).toBe(-218.75);
    expect(parseMoney('($2,430.50)')).toBe(-2430.50);
    expect(parseMoney('not money')).toBeNull();
  });
});

describe('parseReportDateTime', () => {
  it('支援上午、下午、AM、PM 與 24 小時格式', () => {
    expect(parseReportDateTime('2032/5/6 下午5:26:48')!.getHours()).toBe(17);
    expect(parseReportDateTime('2032/5/6 上午12:35:18')!.getHours()).toBe(0);
    expect(parseReportDateTime('2032/5/6 12:16:45 PM')!.getHours()).toBe(12);
    expect(parseReportDateTime('2032/5/6 5:09:19 PM')!.getHours()).toBe(17);
    expect(parseReportDateTime('2032/5/6 AM 8:12:41')!.getHours()).toBe(8);
    expect(parseReportDateTime('2032/5/6 21:56:07')!.getHours()).toBe(21);
    expect(parseReportDateTime('nonsense')).toBeNull();
  });
});

describe('券商匯入預檢與往返', () => {
  it('五筆合成資料經貼上、CSV、再匯入，淨額和費用均不變', () => {
    const first = parsePastedTrades(sample).map((row, i) => buildMockTrade('paper-account', row, String(i)));
    const rows = parseCsvReport(tradesToCsv(first)).rows.map(({ source, input }, i) => buildMockTrade(source, input, String(i)));
    expect(rows).toEqual(first);
    expect(rows.reduce((sum, trade) => sum + trade.pnl, 0)).toBe(846.50);
    expect(rows.reduce((sum, trade) => sum + (trade.charges ?? 0), 0)).toBe(38.50);
  });

  it('混合來源逐列顯示不支援的方向、日期與口數', () => {
    const chunk = vertical(records[0]);
    const report = parsePasteReport([
      chunk, chunk.replace('long', 'flat'), chunk.replace('2032/4/7', '2032/4/31'),
      chunk.replace('\n3\n', '\n3.5\n'), chunk.replace('\n3\n', '\n0\n'), chunk.replace(account, 'DEMO...-SECOND'),
    ].join('\nDetails\n'));
    expect(report.rows.map(row => row.source)).toEqual(['Fictional Exchange · DEMO...-PAPER', 'Fictional Exchange · DEMO...-SECOND']);
    expect(report.errors.map(error => [error.line, error.reason])).toEqual([[18, 'side'], [28, 'time'], [43, 'qty'], [55, 'qty']]);
  });

  it.each([
    '2032/2/30 11:37:18', '2033/2/29 09:42:43', '2032/5/6 24:10:09',
    '2032/5/6 18:60:12', '2032/5/6 17:15:60', '2032/5/6 AM 13:27:48', '2032/5/6 PM 00:08:11',
  ])('日曆與鐘點嚴格驗證 %s', (value) => {
    expect(parseReportDateTime(value)).toBeNull();
  });
});

it('有表頭時保留名稱剛好也是 Broker 的券商，不能吃掉第一列', () => {
  const first = sample.split('Details')[0].replace(broker, 'Broker');
  expect(parsePasteReport(first).rows[0]?.source).toBe('Broker · DEMO...-PAPER');
});

describe('券商報表省略 Details 及試算表整列貼上', () => {
  const tabbed = records.map(cells => [...cells, ''].join('\t'));

  it('缺全部或中間分隔行都維持 5 筆、原始金額與交易順序，後列不得變成標籤', () => {
    for (const input of [sample.replaceAll('Details', ''), sample.replace('Details', ''), records.flat().join('\n')]) {
      const report = parsePasteReport(input);
      expect(report.errors).toEqual([]);
      expect(report.rows.map(row => row.input)).toEqual(parsePastedTrades(sample));
    }
  });

  it('連續交易有標籤時仍保留原始行號，壞掉的一筆不拖累下一筆', () => {
    const text = [...records[0], '回測,區間', ...records[1], ...records[2]].join('\n').replace(records[1][3], 'invalid');
    const report = parsePasteReport(text);
    expect(report.errors).toEqual([{ line: 16, reason: 'time' }]);
    expect(report.rows.map(row => row.line)).toEqual([1, 24]);
    expect(report.rows[0].input.tags).toEqual(['回測', '區間']);
  });

  it('有無表頭的試算表貼上都能還原五筆合成資料、逗點金額與空標籤', () => {
    for (const lines of [tabbed, ['Trades', headings.join('\t'), ...tabbed], tabbed.map(row => row + '\tDetails')]) {
      const report = parsePasteReport(lines.join('\r\n'));
      expect(report.errors).toEqual([]);
      expect(report.rows.map(row => row.input)).toEqual(parsePastedTrades(sample));
      expect(report.rows[4].line).toBe(lines.length);
    }
  });

  it('直式報表兩個時間都缺字，或分頁重複標頭，不把下一筆的內容併入首筆標籤', () => {
    const broken = [...records[1]];
    broken[3] = broken[4] = '?';
    const report = parsePasteReport([...records[0], ...broken, ...headings, ...records[2]].join('\n'));
    expect(report.rows.map(row => [row.line, row.input.tags])).toEqual([[1, []], [35, []]]);
    expect(report.errors).toEqual([{ line: 15, reason: 'time' }]);
  });

  it('試算表按欄名對應，空的必要欄位不能用下一欄的金額代替，行號跟著來源', () => {
    const reorder = (cells: string[]) => [cells[0], cells[1], ...cells.slice(2, 9), cells[10], cells[9], cells[11] ?? ''].join('\t');
    const invalid = [...records[0]];
    invalid[9] = '';
    const report = parsePasteReport([reorder(headings), reorder(invalid), reorder([...records[1], '回測; 突破'])].join('\n'));
    expect(report.errors).toEqual([{ line: 2, reason: 'pnl' }]);
    expect(report.rows.map(row => [row.line, row.input.pnl, row.input.charges, row.input.tags]))
      .toEqual([[3, -55.50, 4.50, ['回測', '突破']]]);
  });

  it('欄名重複時不猜測金額，少欄和多出無欄名的金額不匯入', () => {
    const header = headings.join('\t').replace('Charges', 'Net P&L');
    expect(parsePasteReport(header + '\n' + tabbed[0])).toEqual({ rows: [], errors: [{ line: 1, reason: 'header' }] });
    const report = parsePasteReport([records[0].slice(0, 10).join('\t'), tabbed[1] + '\t$22.75'].join('\n'));
    expect(report.errors).toEqual([{ line: 1, reason: 'row' }, { line: 2, reason: 'row' }]);
    expect(report.rows).toEqual([]);
  });
});

it('券商報表拒絕持倉分鐘數超過可儲存上限的列', () => {
  const text = [broker, account, 'GC', '2032/04/07 08:32:45', '7032/04/07 08:55:18',
    'long', '1', '3100', '3102', '196.75', '3.25'].join('\t');
  expect(parsePasteReport(text)).toEqual({ rows: [], errors: [{ line: 1, reason: 'time' }] });
});
