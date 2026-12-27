import { loadIssue } from '@/lib/loadIssue';
import { LoadNotice } from '@/components/QueryState/QueryState';
import { pnlColor, summarizeOutcomes } from '@/lib/outcomes';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { NoteFormatButtons } from './NoteFormatButtons';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/Modal/Modal';
import { MobileSheet } from '@/components/MobileSheet/MobileSheet';
import { isLegacyPnl } from '@/lib/metrics';
import { useAccountDirectory } from '@/features/settings/useAccountLabels';
import { AccountName } from '@/features/settings/AccountName';
import type { AccountNames } from '@/lib/accountLabel';
import { useTrades } from '@/features/trades/useTrades';
import { useUiStore } from '@/store/uiStore';
import { ActionButton } from '@/components/Icon/ActionButton';
import { StatMark } from '@/components/StatMark/StatMark';
import { Icon } from '@/components/Icon/Icon';
import { MoodGlyph } from '@/components/Icon/MoodGlyph';
import { useNoteViewport } from '@/features/journal/useNoteViewport';
import { useDailyDraft } from '@/features/journal/useDailyDraft';
import { MOOD_OPTIONS } from '@/lib/dailySummary';
import { useNoteCharts } from './useNoteCharts';
import { useDraftSheet } from '@/features/journal/useDraftSave';
import { DraftRecovery } from './DraftRecovery';
import { PORTFOLIO } from '@/lib/apiConfig';
import { journalMoney, simpleReturn } from './amounts';
import { fmtFullDate } from '@/lib/format';
import { toMetricsLang } from '@/i18n';
import { useAverageLoss } from '@/features/trades/useAverageLoss';
import { formatR } from '@/lib/tradeForm';
import type { Trade } from '@/types/trade';
import styles from './DailySummaryEditor.module.css';

interface Props {
  open: boolean;
  date: string | null;
  onClose: () => void;
}

/**
 * 每日總結編輯器（照設計稿 08）：per-user per-date。
 * 統計 tiles 由當日交易即時計算（依 activeAccountIds）；情緒單選；筆記沿用
 * JournalEditor 的防資料丟失模式（debounce 700ms + 卸載 flush）。
 * 手機為 bottom sheet、桌面為 modal（共用 Modal）。
 */
export function DailySummaryEditor({ open, date, onClose }: Props) {
  if (!date) return null;
  return <DailySummaryForm key={date} open={open} date={date} onClose={onClose} />;
}

interface InlineProps {
  date: string;
  focusFrom?: { trigger: HTMLButtonElement };
  focusOnEntry?: boolean;
  compact?: boolean;
}

export function InlineDailySummary({ date, focusFrom, focusOnEntry, compact }: InlineProps) {
  const [revision, setRevision] = useState(0);
  const modalDate = useUiStore((s) => s.dailySummaryDate);
  if (modalDate === date) return null;
  return <DailySummaryForm key={`${date}/${revision}`} inline open compact={compact} date={date} focusFrom={focusFrom} focusOnEntry={focusOnEntry} onClose={() => setRevision((n) => n + 1)} />;
}

/** 選日或按筆代表接續原稿。直接點文中仍由瀏覽器定位，輸入與背景更新不重設選取。 */
function resumeDailyNotes(box: HTMLDivElement) {
  box.focus({ preventScroll: true });
  if (document.activeElement !== box) return;
  window.getSelection()?.collapse(box, box.childNodes.length);
  box.scrollTop = box.scrollHeight;
}

function DailySummaryForm({ open, date, onClose, inline = false, focusFrom, focusOnEntry, compact }: Props & InlineProps & { inline?: boolean }) {
  const { t, i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  const isMobile = useDraftSheet();
  const { names } = useAccountDirectory();
  const activeAccountIds = useUiStore((s) => s.activeAccountIds);

  const tradeQuery = useTrades(activeAccountIds, { enabled: !inline });
  const { data: trades = [] } = tradeQuery;
  const tradeIssue = loadIssue({ [t('state.trades')]: tradeQuery });
  const { mood, setMood, notes, setNotes, draft, isPaused, isError, isFetching, refetch } = useDailyDraft(date);
  const { ready, status: savedStatus } = draft;

  const notesRef = useRef<HTMLDivElement>(null);
  useNoteViewport(notesRef, ready && open);
  const lastEdit = useRef<{ box: HTMLDivElement; html: string } | null>(null);
  const syncNotes = (markup?: string) => {
    const box = notesRef.current;
    if (!box) return;
    const html = markup ?? box.innerHTML;
    lastEdit.current = { box, html };
    setNotes(html);
  };
  // 從總結開啟整頁逐筆筆記時只暫時隱藏外殼。回來時恢復編輯內容，勿重讀舊版。
  useLayoutEffect(() => {
    const box = notesRef.current;
    if (!open || !ready || !box) return;
    // 本次輸入已反映在 DOM，避免再序列化數 MB 截圖或重設選取範圍。
    if (lastEdit.current?.box !== box || lastEdit.current.html !== notes) {
      if (box.innerHTML !== notes) box.innerHTML = notes;
      lastEdit.current = null;
    }
  }, [open, ready, notes]);

  // 只有使用者點擊或按 Enter 選日才移動焦點，網路慢時勿搶走已移往別處的輸入。
  useLayoutEffect(() => {
    const box = notesRef.current;
    if (!ready || !box || !open) return;
    // 面板顯示時編輯區可能還在讀取。已移往其他欄位就不改變選取或搶焦點。
    if (!inline) {
      if (document.activeElement === box) window.getSelection()?.collapse(box, box.childNodes.length);
      return;
    }
    // 只有從月曆進入且焦點還停在新頁面容器時才接手。載入期間若已操作別的欄位就不搶焦點。
    if (focusOnEntry && document.activeElement === box.closest('main')) {
      resumeDailyNotes(box);
      return;
    }
    if (!focusFrom || document.activeElement !== focusFrom.trigger) return;
    resumeDailyNotes(box);
    box.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
  }, [ready, open, inline, focusFrom, focusOnEntry]);

  const dayTrades = useMemo(
    () => inline ? [] : trades.filter((tr) => tr.date === date),
    [trades, date, inline],
  );

  const stats = useMemo(() => summarizeOutcomes(dayTrades), [dayTrades]);

  const closing = useRef(false);
  const closeAfterSave = async (retry: boolean) => {
    if (closing.current) return;
    closing.current = true;
    const ok = await (retry ? draft.save() : draft.requestClose());
    closing.current = false;
    if (ok) onClose();
  };
  const flushAndClose = () => void closeAfterSave(false);

  const toggleMood = (m: string) => setMood((cur) => (cur === m ? null : m));

  const exec = (cmd: string) => {
    notesRef.current?.focus();
    document.execCommand(cmd);
    syncNotes();
  };

  const markerQuery = useUiStore(s => inline ? undefined : s.dailyMarkerQuery);
  const charts = useNoteCharts(notesRef, ready && open, notes, syncNotes, date, draft, { markerQuery });

  const showSave = ready && !draft.demo && savedStatus !== 'error';

  const recovery = (
    <DraftRecovery draft={draft} notes={notes}
      details={[date, ...(mood ? [t(`journal.moods.${mood}`, mood)] : [])]}
      pausedSource={isPaused && !ready ? t('state.daily') : undefined}
      onReload={isError && !isFetching && !ready ? () => void refetch() : undefined}
      onRetry={inline ? undefined : () => void closeAfterSave(true)}
      compact
      onDiscard={onClose} />
  );
  const editor = (
    <div
      ref={notesRef}
      className={`${styles.editor} ${charts.preview} ${inline ? styles.ruled : ''}`}
      data-initial-focus={!inline || undefined}
      tabIndex={inline ? undefined : 0}
      contentEditable={ready}
      role="textbox"
      aria-multiline="true"
      aria-readonly={!ready}
      aria-label={t('journal.dailyNotes')}
      aria-busy={!ready}
      suppressContentEditableWarning
      data-placeholder={inline || ready || isPaused || isError ? undefined : t('journal.loading')}
      onInput={() => syncNotes()}
      {...charts.editor}
    />
  );

  if (inline) {
    const state = !ready ? t('journal.loading') : savedStatus === 'idle' ? '' :
      savedStatus === 'error' ? t('journal.saveFailed') : t(`journal.${savedStatus}`);
    return (
      <div className={styles.daily} data-compact={compact || undefined}>
        <div className={styles.lineTools}>
          <button type="button" className={styles.pen} disabled={!ready} aria-label={t('journal.dayReview')}
            data-hint={state ? `${t('journal.dayReview')} · ${state}` : undefined}
            onClick={() => { if (notesRef.current) resumeDailyNotes(notesRef.current); }} data-state={savedStatus}>
            <Icon name={!ready || savedStatus === 'saving' ? 'spinner' : savedStatus === 'saved' && !PORTFOLIO ? 'check' : 'pencil'} size={20} />
          </button>
          <span className="sr-only" role="status">{state}</span>
          {charts.tool}
          <div role="group" aria-label={t('journal.dailyMood')} className={styles.faces}>
            {MOOD_OPTIONS.map((m) => (
              <button key={m} type="button" disabled={!ready} aria-pressed={mood === m}
                aria-label={t(`journal.moods.${m}`, m)} onClick={() => toggleMood(m)}>
                <MoodGlyph mood={m} />
              </button>
            ))}
          </div>
        </div>
        {editor}
        {recovery}
      </div>
    );
  }

  const content = (
    <div className={styles.wrap}>
      {recovery}
        {/* 統計 tiles */}
        {tradeIssue ? <LoadNotice issue={tradeIssue} /> : (
          <div className={styles.tiles}>
            <div className={styles.tile}>
              <div className={styles.tileLabel}>{t(dayTrades.some(isLegacyPnl) ? 'tradeForm.booked' : 'dayDetail.netPnl')}</div>
              <div className={`${styles.tileValue} mono`} style={{ color: pnlColor(stats.netPnl) }}>
                {stats.tradesCount ? journalMoney(stats.netPnl) : '—'}
              </div>
            </div>
            <div className={styles.tile}>
              <div className={styles.tileLabel}><StatMark icon={PORTFOLIO ? 'chart' : 'trophy'} label={t(PORTFOLIO ? 'journal.lotReturn' : 'dayDetail.winRate')} /></div>
              <div className={`${styles.tileValue} mono`}>{PORTFOLIO ? simpleReturn(dayTrades) : stats.tradesCount ? `${Math.round(stats.winRate)}%` : '—'}</div>
            </div>
            <div className={styles.tile}>
              <div className={styles.tileLabel}><StatMark icon="trades" label={t('dayDetail.trades')} /></div>
              <div className={`${styles.tileValue} mono`}>{stats.tradesCount}</div>
            </div>
          </div>
        )}

        {/* 今日整體情緒（單選） */}
        <div role="group" aria-label={t('journal.dailyMood')} className={styles.moodChips}>
          {MOOD_OPTIONS.map((m) => (
            <button key={m} type="button" className={styles.moodChip} disabled={!ready}
              aria-label={t(`journal.moods.${m}`, m)} onClick={() => toggleMood(m)} aria-pressed={mood === m}>
              <MoodGlyph mood={m} />
            </button>
          ))}
        </div>

        {/* 筆記 */}
        <div className={styles.editorBox}>
          <div className={styles.toolbar}>
            <NoteFormatButtons className={styles.toolIcon} disabled={!ready} onFormat={exec} />
            {charts.tool}
            {/* idle（從未儲存過）時不渲染任何狀態——同 JournalEditor：空的比錯的好。 */}
            {savedStatus !== 'idle' && (
              <span
                className={styles.savedStatus}
                style={{ color: savedStatus === 'error' ? 'var(--red)' : savedStatus === 'saved' ? 'var(--green)' : 'var(--sub)' }}
                role={savedStatus === 'error' ? 'alert' : 'status'}
              >
                {savedStatus === 'error'
                  ? t('journal.saveFailed')
                  : savedStatus === 'saving'
                    ? t('journal.saving')
                    : savedStatus === 'saved'
                      ? t('journal.saved')
                      : t('journal.editing')}
              </span>
            )}
          </div>
          {editor}
        </div>

        {/* 當日檢討 */}
        {!tradeIssue && (
          <div role="group" aria-label={t('journal.dayReview')}>
            {dayTrades.length === 0 ? (
              <div className={styles.noTrades}>{t('journal.noTradesDay')}</div>
            ) : (
              <div className={styles.reviewList}>
                {dayTrades.map((tr) => (
                  <ReviewRow
                    key={tr.id}
                    trade={tr}
                    account={activeAccountIds.length > 1 ? names.get(tr.accountId) ?? null : undefined}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
  );

  const subtitle = [fmtFullDate(date, lang), draft.demo && t('shell.demoShort')].filter(Boolean).join(' · ');

  // 手機（≤640px）：全螢幕 sheet、右上確認。
  if (isMobile) {
    return (
      <MobileSheet
        open={open}
        onClose={flushAndClose}
        title={t('journal.dailyTitle')}
        subtitle={subtitle}
        headerRight={showSave && (
          <ActionButton icon="check" label={t('common.save')} tone="primary" onClick={flushAndClose} />
        )}
      >
        {content}
      </MobileSheet>
    );
  }

  // 桌面共用 Modal，確認置於表尾。
  return (
    <Modal
      open={open}
      onClose={flushAndClose}
      title={t('journal.dailyTitle')}
      subtitle={subtitle}
      width={560}
      footer={showSave && (
        <ActionButton icon="check" label={t('common.save')} tone="primary" onClick={flushAndClose} />
      )}
    >
      {content}
    </Modal>
  );
}

/** 當日檢討的一列＝一筆交易；點下去開啟該筆交易的筆記（疊在本編輯器之上，關閉後回到這裡）。 */
function ReviewRow({ trade, account }: { trade: Trade; account?: AccountNames | null }) {
  const { t } = useTranslation();
  const openJournalModal = useUiStore((s) => s.openJournalModal);
  const isLong = trade.side === 'Long';
  // R 值（2026-07 改版：pnl ÷ 使用者全部歷史平均虧損，不隨帳戶/日期篩選變動）。
  const { data: averageLossData } = useAverageLoss();
  const averageLoss = averageLossData?.averageLoss ?? null;
  return (
    <button
      type="button"
      className={styles.reviewRow}
      onClick={() => openJournalModal(trade, 'notes')}
      aria-label={[t('journal.openTradeNote', { sym: trade.sym }), account?.full, journalMoney(trade.pnl)].filter(Boolean).join(' · ')}
    >
      <span className={`${styles.reviewBadge} ${isLong ? styles.badgeLong : styles.badgeShort} mono`}>
        <Icon name={isLong ? 'arrowUpRight' : 'arrowDownRight'} hint={t(isLong ? 'tradelog.filterLong' : 'tradelog.filterShort')} />
      </span>
      <span className={styles.reviewSym}>{trade.sym}</span>
      <span className={`${styles.reviewR} mono`} data-hint={t(PORTFOLIO ? 'journal.lotReturn' : 'tradelog.colR')}>
        {PORTFOLIO ? simpleReturn([trade]) : formatR(trade.pnl, averageLoss)}
      </span>
      <span className={`${styles.reviewPnl} mono`} style={{ color: pnlColor(trade.pnl) }}>
        {journalMoney(trade.pnl)}
      </span>
      {account !== undefined && <span className={styles.account}><AccountName entry={account ?? undefined} /></span>}
    </button>
  );
}
