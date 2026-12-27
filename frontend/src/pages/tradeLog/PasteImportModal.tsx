import { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { useIsDemoAccount } from '@/features/auth/useIsDemoAccount';
import { useTranslation } from 'react-i18next';
import { newWriteId } from '@/lib/writeId';
import { Icon } from '@/components/Icon/Icon';
import { ActionButton } from '@/components/Icon/ActionButton';
import { Modal } from '@/components/Modal/Modal';
import { Dropdown } from '@/components/Dropdown/Dropdown';
import { useTrades } from '@/features/trades/useTrades';
import { useInstruments } from '@/features/instruments/useInstruments';
import { useMediaQuery } from '@/lib/useMediaQuery';
import type { AccountOption } from '@/lib/accountLabel';
import { writeFailureText } from '@/lib/apiError';
import { parseCsvReport } from '@/lib/csv';
import { parsePasteReport } from '@/lib/pasteImport';
import { importFailure, priceImport, reviewSelection } from '@/lib/importReview';
import { ImportReview, ReviewTotals, type ImportView } from './ImportReview';
import { initialDestinations, mapImportRows, type MappedTrade } from '@/lib/tradeImport';
import styles from './PasteImportModal.module.css';

interface Props {
  open: boolean;
  csv?: string;
  pasted?: string;
  defaultAccountId: string;
  accounts: AccountOption[];
  onClose: () => void;
  onImport: (rows: MappedTrade[], requestId: string) => Promise<void>;
}

/** 兩種來源共用預覽、帳戶對應和確認。父層在關閉後卸載，失敗期間保留完整輸入。 */
export function PasteImportModal({ open, csv, pasted = '', accounts, defaultAccountId, onClose, onImport }: Props) {
  const { t } = useTranslation();
  const demo = useIsDemoAccount();
  const [requestId] = useState(newWriteId);
  const [text, setText] = useState(pasted);
  const [overrides, setOverrides] = useState(new Map<string, string>());
  const [view, setView] = useState<ImportView>({ filter: 'all', page: 0 });
  const tall = useMediaQuery('(min-height: 560px)');
  const [selection, setSelection] = useState(new Map<number, boolean>());
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const region = useRef<HTMLElement>(null);
  const parsed = useMemo(() => csv == null ? parsePasteReport(text) : parseCsvReport(csv), [csv, text]);
  const instruments = useInstruments();
  const report = useMemo(() => priceImport(parsed, instruments.data ?? []), [parsed, instruments.data]);
  const sources = useMemo(() => [...new Set(report.rows.map((row) => row.source))], [report]);
  const ids = useMemo(() => accounts.map((account) => account.id), [accounts]);
  const existing = useTrades(ids, { verify: true });
  const online = useSyncExternalStore(onlineManager.subscribe, () => onlineManager.isOnline());
  const mapping = useMemo(() => {
    const result = initialDestinations(sources, ids, defaultAccountId);
    for (const [source, id] of overrides) result.set(source, ids.includes(id) ? id : '');
    return result;
  }, [sources, ids, defaultAccountId, overrides]);
  const rows = useMemo(() => mapImportRows(report.rows, mapping, existing.data ?? []), [report, mapping, existing.data]);
  const review = useMemo(() => reviewSelection(rows, selection), [rows, selection]);
  const { selected, duplicates } = review;
  const total = rows.length + report.errors.length;
  const paused = !online || existing.isPaused || instruments.isPaused;
  const pending = !paused && (existing.isFetching || instruments.isFetching);
  const failed = existing.isError || instruments.isError;
  const verified = !paused && !pending && !failed && !!existing.data && !!instruments.data;
  const ready = !demo && verified && !busy && selected.length > 0 && selected.length <= 5000
    && !review.unmapped;
  const close = () => { if (!submitting.current) onClose(); };

  const confirm = async () => {
    if (!ready || !onlineManager.isOnline() || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setFailure('');
    try {
      await onImport(selected.map((row) => row.input), requestId);
      onClose();
    } catch (error) {
      const issue = importFailure(error, selected);
      setFailure(issue ? t('pasteImport.invalid', issue) : writeFailureText(error, 'create', (key) => t(key)));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const hasSource = csv != null || !!text.trim();
  const footer = hasSource && (
    <div className={styles.footer}>
      {failure && <div className={styles.error} role="alert">{failure}</div>}
      {selected.length > 5000 && <div className={styles.error} role="alert">{t('pasteImport.limit')}</div>}
      <div className={styles.buttons}>
        {pending && <span className={styles.hint}>{t('pasteImport.waiting')}</span>}
        {verified && !!rows.length && <ReviewTotals review={review} />}
        <div className={styles.footerSpacer} />
        <ActionButton icon="close" tone="soft" disabled={busy} onClick={close} label={t('common.cancel')} />
        <ActionButton icon="check" tone="primary" disabled={!ready} busy={busy}
          count={selected.length} onClick={() => void confirm()}
          label={busy ? t('pasteImport.sending') : t('pasteImport.confirm', { count: selected.length })} />
      </div>
    </div>
  );

  return (
    <Modal open={open} onClose={close} width={hasSource ? 920 : 620} footer={footer}
      stickyFooter={tall && !failure && selected.length <= 5000}
      title={t(csv == null ? 'pasteImport.title' : 'pasteImport.csvTitle')}
      subtitle={<>{demo && <strong>{t('shell.demoShort')} </strong>}{csv != null && t('pasteImport.csvHelp')}</>}>
      {csv == null && (
        <div className={styles.source} data-filled={!!text || undefined}>
          {!text && (
            <span aria-hidden="true" className={styles.paperClip}>
              <Icon name="clipboard" size={28} />
              {t('pasteImport.raw')}
            </span>
          )}
          <textarea data-initial-focus={pasted ? undefined : true} className={styles.textarea}
            aria-label={t('pasteImport.raw')} value={text} disabled={busy}
            spellCheck={false} autoCorrect="off" autoCapitalize="none" aria-description={t('pasteImport.placeholder')}
            onChange={(e) => {
              setText(e.target.value);
              setView({ filter: 'all', page: 0 });
              setSelection(new Map());
              setOverrides(new Map());
              setFailure('');
            }} />
        </div>
      )}
      {paused && <p role="status" className={styles.hint}>{t('pasteImport.offline')}</p>}
      {!paused && !pending && failed && (
        <div role="alert" className={styles.error}>
          {t('pasteImport.checkFailed')}
          <ActionButton icon="retry" label={t('pasteImport.checkFailed')}
            onClick={() => { void existing.refetch(); void instruments.refetch(); }} />
        </div>
      )}
      {total > 0 ? (
        <div className={styles.preview}>
          {verified && (
            <div className={styles.summary}>
              <span role="status">
                {t('pasteImport.summary', { total, valid: rows.length, skipped: total - selected.length, count: duplicates })}
              </span>
              {!!rows.length && (
                <ActionButton icon="chevronDown" size="sm" label={t('pasteImport.view')} onClick={() => {
                  region.current?.focus({ preventScroll: true });
                  region.current?.scrollIntoView({ block: 'start' });
                }} />
              )}
            </div>
          )}
          {verified && report.errors.length > 0 && (
            <ul className={styles.errors}>
              {report.errors.map(({ line, reason }) => (
                <li key={line}>{t('pasteImport.invalid', { line, reason: t('pasteImport.issue' + reason[0].toUpperCase() + reason.slice(1)) })}</li>
              ))}
            </ul>
          )}
          {sources.length > 0 && (
            <fieldset className={styles.mapping} disabled={busy}>
              <legend className={styles.previewLabel}>{t('pasteImport.map')}</legend>
              {sources.map((source) => (
                <label className={styles.pair} key={source}>
                  <span>{source || t('pasteImport.noSource')}</span>
                  <Dropdown label={source || t('pasteImport.noSource')} options={accounts.map(({ id, label }) => ({ value: id, label }))}
                    placeholder={t('tradeForm.selectAccount')} value={mapping.get(source) ?? ''}
                    onChange={(id) => {
                      setOverrides(new Map(overrides).set(source, id));
                      // 改變目的地後重新查重，不替使用者勾回手動排除的交易。
                      setSelection(new Map([...selection].filter(([, checked]) => !checked)));
                      setView({ filter: 'all', page: 0 });
                      setFailure('');
                    }} />
                </label>
              ))}
            </fieldset>
          )}
          {verified && rows.length > 0 && (
            <ImportReview region={region} rows={rows} accounts={accounts} review={review} busy={busy} view={view} onView={setView}
              selection={selection} onSelection={setSelection} />
          )}
        </div>
      ) : (csv != null || text.trim()) && <p className={styles.error}>{t('pasteImport.empty')}</p>}
    </Modal>
  );
}
