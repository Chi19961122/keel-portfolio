import type { Trade } from '@/types/trade';
import { tradesToCsv } from './csv';
import { historicalLoss } from './outcomes';

interface ExportData {
  formatVersion: number;
  settings: { platforms: { accounts: { id: string }[] }[] };
  trades: Trade[];
  journals: { tradeId: string; accountId: string; notes: string }[];
  dailySummaries: unknown[];
  transactions: unknown[];
  counts: Record<string, number>;
}

/** 只接受有完整集合、筆數及可對回原交易筆記的 v2 回應。未知欄位由原始 JSON 保留。 */
export function readExportData(payload: unknown): ExportData {
  const backup = payload as ExportData;
  if (backup?.formatVersion !== 2 || !Array.isArray(backup.settings?.platforms)) {
    throw new Error('匯出格式或帳戶清單不完整');
  }
  for (const key of ['trades', 'journals', 'dailySummaries', 'transactions'] as const) {
    if (!Array.isArray(backup[key]) || backup[key].length !== backup.counts?.[key]) {
      throw new Error('匯出筆數不一致');
    }
  }
  const accounts = new Set(backup.settings.platforms.flatMap((p) => p.accounts.map((a) => a.id)));
  const owners = new Map<string, string>();
  for (const trade of backup.trades) {
    if (!trade.id || owners.has(trade.id) || !accounts.has(trade.accountId) || !Number.isFinite(trade.pnl)) {
      throw new Error('交易編號、帳戶或金額不正確');
    }
    owners.set(trade.id, trade.accountId);
  }
  const linked = new Set<string>();
  for (const journal of backup.journals) {
    if (typeof journal.notes !== 'string' || !journal.accountId || owners.get(journal.tradeId) !== journal.accountId
      || linked.has(journal.tradeId)) throw new Error('筆記資料不完整或無法對應交易');
    linked.add(journal.tradeId);
  }
  return backup;
}

/** 用同一份回應做帳戶篩選、筆記連結和歷史虧損計算，不混用跨時間的快取。 */
export function buildSelectedCsv(backup: ExportData, accountIds: readonly string[]) {
  const selected = new Set(accountIds);
  const available = new Set(backup.settings.platforms.flatMap((p) => p.accounts.map((a) => a.id)));
  if (!selected.size || accountIds.some((id) => !available.has(id))) throw new Error('匯出帳戶已失效');
  const trades = backup.trades.filter((trade) => selected.has(trade.accountId));
  const notes = new Map(backup.journals.map((journal) => [journal.tradeId, journal.notes]));
  const { averageLoss } = historicalLoss(backup.trades);
  return { count: trades.length, csv: tradesToCsv(trades, notes, averageLoss) };
}
