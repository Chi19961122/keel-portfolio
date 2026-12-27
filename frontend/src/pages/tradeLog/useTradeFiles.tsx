import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionButton } from '@/components/Icon/ActionButton';
import { useTradeMutations } from '@/features/trades/useTradeMutations';
import { readBackup } from '@/features/settings/readBackup';
import { buildSelectedCsv } from '@/lib/exportData';
import { buildAccountOptions } from '@/lib/accountLabel';
import { downloadTextFile, parseCsvReport } from '@/lib/csv';
import { parsePasteReport } from '@/lib/pasteImport';
import { todayISO } from '@/lib/today';
import { prefillAccountId } from '@/lib/tradeForm';
import type { MappedTrade } from '@/lib/tradeImport';
import { NAME_TRANSLATIONS, useUiStore } from '@/store/uiStore';
import { toMetricsLang } from '@/i18n';
import { PasteImportModal } from './PasteImportModal';

interface Preview {
  account: string;
  csv?: string;
  pasted?: string;
}

/** 設定與交易頁共用匯入核對流程。開啟時記錄目的帳戶，避免讀檔期間跟著檢視切換。 */
export function useTradeFiles({ direct = false, onEdit }: { direct?: boolean; onEdit?: (open: boolean) => void } = {}) {
  const { t, i18n } = useTranslation();
  const isZh = toMetricsLang(i18n.language) === 'zh';
  const activeAccountIds = useUiStore((s) => s.activeAccountIds);
  const platforms = useUiStore((s) => s.platforms);
  const { importTrades } = useTradeMutations();
  const version = useUiStore((s) => s.settingsVersion);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [csvBusy, setCsvBusy] = useState(false);
  const [csvNotice, setCsvNotice] = useState<string | null>(null);
  const [csvError, setCsvError] = useState('');
  useEffect(() => { onEdit?.(!!preview || csvBusy); }, [onEdit, preview, csvBusy]);

  const [chosen, setImportAccountId] = useState(() => prefillAccountId(activeAccountIds));
  const accountOptions = useMemo(() => buildAccountOptions(platforms,
    (name) => (isZh ? NAME_TRANSLATIONS[name] ?? name : name), { excludeArchived: true }), [platforms, isZh]);
  const target = direct ? prefillAccountId(activeAccountIds) : chosen;
  const importAccountId = accountOptions.some((option) => option.id === target) ? target : '';
  // 設定頁先選帳戶。交易頁可先檢視，在核對畫面補齊每個來源的目的帳戶後才能送出。
  const importDisabled = direct ? accountOptions.length === 0 : !importAccountId;

  const runImport = async (inputs: MappedTrade[], requestId: string) => {
    const targets = new Set(inputs.map((input) => input.destinationAccountId));
    const result = await importTrades.mutateAsync({ requestId, accountId: inputs[0].destinationAccountId, trades: inputs });
    if (useUiStore.getState().settingsVersion !== version) return;
    const labels = accountOptions.filter((option) => targets.has(option.id)).map((option) => option.label);
    const done = t('tradelog.importDoneWithAccount', { count: result.imported, account: labels.join(', ') });
    const unmatched = result.unmatchedRowCount > 0
      ? ' ' + t('tradelog.importUnmatchedSymbols', {
          unmatchedCount: result.unmatchedRowCount,
          symbols: result.unmatchedSymbols.join(', '),
        })
      : '';
    // API 已在同一筆資料庫交易內同步標籤。只採用回傳清單，不能把新標籤逐一重送。
    const tooLong = new Set(inputs.flatMap((input) => input.tags).filter((tag) => [...tag.trim()].length > 64));
    if (result.catalogTags) useUiStore.getState().mergeTags(result.catalogTags);
    const tagStatus = !result.catalogTags ? t('settings.tagSyncMissing')
      : tooLong.size ? t('settings.tagImportNotice', { count: tooLong.size }) : '';
    setCsvNotice([done + unmatched, tagStatus].filter(Boolean).join(' '));
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || csvBusy || preview || importDisabled) return;
    event.target.value = '';
    setCsvNotice(null);
    setCsvError('');
    setCsvBusy(true);
    try {
      const csv = await file.text();
      if (useUiStore.getState().settingsVersion === version) setPreview({ csv, account: importAccountId });
    } catch {
      setCsvError(t('pasteImport.readFailed'));
    } finally {
      setCsvBusy(false);
    }
  };

  /** 匯出當下重讀完整交易及筆記。切換登入者或選取帳戶時，舊回應不得當作新範圍下載。 */
  const handleExportCsv = async () => {
    setCsvBusy(true);
    setCsvNotice(null);
    setCsvError('');
    try {
      const { data } = await readBackup();
      const current = useUiStore.getState();
      if (current.settingsVersion !== version) return;
      if (activeAccountIds.length !== current.activeAccountIds.length
        || activeAccountIds.some((id) => !current.activeAccountIds.includes(id))) {
        setCsvError(t('settings.scopeChanged'));
        return;
      }
      const { csv, count } = buildSelectedCsv(data, activeAccountIds);
      const filename = `keel-trades-${todayISO()}.csv`;
      downloadTextFile(filename, csv);
      setCsvNotice(t('tradelog.exportDone', { filename, count }));
    } catch {
      setCsvError(t('tradelog.exportFailed'));
    } finally {
      setCsvBusy(false);
    }
  };


  useEffect(() => {
    if (!direct || preview || csvBusy || importDisabled) return;
    // 只處理使用者主動貼上的、可解析的交易表。文字欄、其他視窗及普通文字保留瀏覽器行為。
    const handlePaste = (event: ClipboardEvent) => {
      if (!fileInputRef.current || event.defaultPrevented || document.querySelector('[role="dialog"],[role="alertdialog"]')) return;
      if (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable],[role="textbox"]')) return;
      const text = event.clipboardData?.getData('text/plain');
      if (!text || !/[\t\n]/.test(text)) return;
      const file = /,/.test(text) && parseCsvReport(text).rows.length ? { csv: text } : null;
      if (!file && !parsePasteReport(text).rows.length) return;
      event.preventDefault();
      setCsvNotice(null);
      setCsvError('');
      setPreview({ account: importAccountId, ...(file ?? { pasted: text }) });
    };
    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  }, [direct, preview, csvBusy, importDisabled, importAccountId]);

  const buttons = (
    <>
      <ActionButton icon="upload" label={t('tradelog.importCsv')} disabled={importDisabled || csvBusy}
        tone="soft" onClick={() => fileInputRef.current?.click()} />
      <ActionButton icon="clipboard" label={t('tradelog.pasteImport')} disabled={importDisabled || csvBusy}
        tone="soft" onClick={() => { setCsvNotice(null); setCsvError(''); setPreview({ account: importAccountId }); }} />
    </>
  );
  const dialog = (
    <>
      <input ref={fileInputRef} type="file" accept=".csv,text/csv" hidden onChange={handleImportFile} />
      {preview && (
        <PasteImportModal open csv={preview.csv} pasted={preview.pasted} accounts={accountOptions}
          defaultAccountId={preview.account} onClose={() => setPreview(null)} onImport={runImport} />
      )}
    </>
  );
  return {
    activeAccountIds, accountOptions, importAccountId, setImportAccountId,
    buttons, dialog, csvBusy, csvNotice, csvError, handleExportCsv,
  };
}
