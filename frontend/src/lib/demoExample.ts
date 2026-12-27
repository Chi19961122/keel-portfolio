import type { JournalSummary } from './behavior';
import { buildHoldingDistribution, buildHourlyStats } from './reports';
import { buildMockTrade, combineLocalDateTime } from './tradeForm';
import { buildWeeklyReport } from './weeklyReport';

/**
 * 只供示範教學讀取。使用獨立 ID 和當地時間，不接觸帳戶、查詢快取或匯出。
 * 試算、持倉與週報沿用正式流程，讓四個畫面能從同兩筆交易核對到分。
 */
export function buildDemoExample(lang: 'en' | 'zh') {
  const date = '2026-10-07';
  const rows = [
    { entry: 20200, exit: 20210, open: '09:32', close: '09:50', emotion: 'calm', mistake: false },
    { entry: 20214, exit: 20210, open: '10:11', close: '10:17', emotion: 'impatient', mistake: true },
  ];
  const trades = rows.map((row, i) => buildMockTrade('example', {
    date,
    sym: 'NQ',
    side: 'Long',
    qty: 1,
    tags: [],
    entry: row.entry,
    exit: row.exit,
    openedAt: combineLocalDateTime(date, row.open),
    closedAt: combineLocalDateTime(date, row.close),
  }, `example-${i}`));
  const journals: JournalSummary[] = trades.map((trade, i) => ({
    tradeId: trade.id,
    accountId: trade.accountId,
    date,
    symbol: trade.sym,
    emotions: [rows[i].emotion],
    mistakes: [{ label: 'early', checked: rows[i].mistake }],
  }));
  return {
    date, trades, journals,
    holding: buildHoldingDistribution(trades, lang),
    hourly: buildHourlyStats(trades),
    week: buildWeeklyReport(trades, journals, { from: '2026-10-05', to: '2026-10-11' }),
  };
}
