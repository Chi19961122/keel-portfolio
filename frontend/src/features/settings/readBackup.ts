import { apiFetch } from '@/lib/apiClient';
import { API_BASE_URL } from '@/lib/apiConfig';
import { readExportData } from '@/lib/exportData';
import { exportJournals } from '@/lib/journal';
import { mockJournalStore } from '@/lib/mockJournalStore';
import { mockTradeStore } from '@/lib/mockTradeStore';
import { mockDailyStore } from '@/lib/mockDailyStore';
import { mockTransactionStore } from '@/lib/mockTransactionStore';
import { useUiStore } from '@/store/uiStore';

/** 匯出時重讀全部資料。正式 JSON 保留伺服器原文，避免浮點轉換改寫歷史報價。 */
export async function readBackup() {
  if (API_BASE_URL) {
    const res = await apiFetch('/api/export');
    if (!res.ok) throw new Error(`匯出失敗：${res.status}`);
    const text = await res.text();
    return { text, data: readExportData(JSON.parse(text)) };
  }
  const { platforms, tagsList } = useUiStore.getState();
  const trades = mockTradeStore.getByAccounts(platforms.flatMap((p) => p.accounts.map((a) => a.id)));
  const journals = exportJournals(trades, mockJournalStore.entries());
  const dailySummaries = mockDailyStore.entries();
  const transactions = mockTransactionStore.getAll();
  const data = readExportData({
    formatVersion: 2,
    exportedAt: new Date().toISOString(),
    settings: { platforms, tags: tagsList },
    trades,
    journals,
    dailySummaries,
    transactions,
    disciplineRules: null,
    counts: {
      trades: trades.length, journals: journals.length,
      dailySummaries: dailySummaries.length, transactions: transactions.length,
    },
  });
  return { text: JSON.stringify(data, null, 2), data };
}
