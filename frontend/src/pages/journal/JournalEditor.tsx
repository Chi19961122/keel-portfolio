import { TradeLabel } from '@/features/trades/TradeLabel';
import { isStrategy, strategyLabel, tradeGroup, tradeGroups } from '@/lib/strategy';
import { pnlColor } from '@/lib/outcomes';
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { NoteFormatButtons } from './NoteFormatButtons';
import { useTranslation } from 'react-i18next';
import { flushSync } from 'react-dom';
import { useTabs } from '@/components/Tabs/useTabs';
import { useAccountLabels } from '@/features/settings/useAccountLabels';
import { ActionButton } from '@/components/Icon/ActionButton';
import { MoodGlyph } from '@/components/Icon/MoodGlyph';
import { Icon, type IconName } from '@/components/Icon/Icon';
import { StatMark } from '@/components/StatMark/StatMark';
import { useJournal } from '@/features/journal/useJournal';
import { useJournalMutation } from '@/features/journal/useJournalMutation';
import {
  emptyJournalEntry,
  standardMistakes,
  journalContentKey,
  type MistakeItem,
} from '@/lib/journal';
import { MOOD_OPTIONS } from '@/lib/dailySummary';
import { countImagesInHtml } from '@/lib/imagePaste';
import { sanitizeNotes } from '@/lib/sanitizeNotes';
import { useNoteCharts } from './useNoteCharts';
import { useNoteViewport } from '@/features/journal/useNoteViewport';
import { useDraftSave } from '@/features/journal/useDraftSave';
import { DraftRecovery } from './DraftRecovery';
import { PORTFOLIO } from '@/lib/apiConfig';
import { twd } from '@/lib/etf';
import { journalMoney, simpleReturn } from './amounts';
import { fmtFullDate } from '@/lib/format';
import { toMetricsLang } from '@/i18n';
import { useAverageLoss } from '@/features/trades/useAverageLoss';
import { formatR } from '@/lib/tradeForm';
import type { Trade } from '@/types/trade';
import styles from './JournalEditor.module.css';
import { useInstruments } from '@/features/instruments/useInstruments';
import { fmtPriceBySymbol } from '@/lib/priceFormat';

interface Props {
  trade: Trade;
  onDiscard: () => void;
  startWriting?: boolean;
  markerQuery?: string;
  /**
   * 版面變體：
   * - modal（預設，緊湊，桌面彈窗）
   * - page（整頁，編輯區更高）
   * - sheet（手機三分頁 筆記｜情緒｜進出場）
   */
  variant?: 'modal' | 'page' | 'sheet';
}

type SheetTab = 'entry' | 'emotions' | 'notes';
const defaultMistakes = new Set(
  [...standardMistakes('en'), ...standardMistakes('zh')].map(({ label }) => label),
);

/** 只有沒有修改或已確實寫入才允許離開。失敗後須明確重試或確認放棄。 */
export interface JournalEditorHandle {
  requestClose: () => Promise<boolean>;
}

/**
 * Journal 編輯器主體（交易摘要、tags、情緒、錯誤檢討、筆記）。
 * 由 JournalModal（彈窗）與 JournalPage（整頁）共用；
 * 只在編輯期間掛載，卸載時 flush 尚未寫入的變更。
 */
export const JournalEditor = forwardRef<JournalEditorHandle, Props>(function JournalEditor(
  { trade, variant = 'modal', onDiscard, startWriting, markerQuery },
  ref,
) {
  // 價格顯示位數依商品 tickSize 決定（見 lib/priceFormat）；API 模式下這裡是後端權威值。
  const { data: instruments = [] } = useInstruments();
  const { t, i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  // R 值（2026-07 改版：pnl ÷ 使用者全部歷史平均虧損，不隨帳戶/日期篩選變動）。
  const { data: averageLossData } = useAverageLoss();
  const averageLoss = averageLossData?.averageLoss ?? null;

  // 筆記以交易 id 為鍵（一筆交易至多一篇）。
  const account = useAccountLabels().get(trade.accountId);
  const key = trade.id;

  const { data: stored, isFetched, isFetching, isPaused, isError, refetch } = useJournal(key, true);
  const mutation = useJournalMutation();

  const [emotions, setEmotions] = useState<string[]>([]);
  const [mistakes, setMistakes] = useState<MistakeItem[]>([]);
  const [fontSize, setFontSize] = useState(16);
  const [newEmotion, setNewEmotion] = useState('');
  const [newMistake, setNewMistake] = useState('');
  // 手機三分頁：目前分頁（換交易時回到筆記）。
  const [sheetTab, setSheetTab] = useState<SheetTab>('notes');
  const sheet = useTabs<SheetTab>(['notes', 'emotions', 'entry'], sheetTab, setSheetTab);
  const emotionInput = useRef<HTMLInputElement>(null);
  const mistakeInput = useRef<HTMLInputElement>(null);
  // contentEditable 為非受控，但把最新 HTML 鏡射到 state，儲存時一律讀 state。
  const [notes, setNotes] = useState('');
  // Clear 前的筆記留底（HTML）：非 null 時顯示「已清空—復原」列。Clear 是整個編輯器
  // 唯一的破壞性動作，而內容就是本產品的價值，必須可反悔；數秒後過期視同確認。
  const [clearUndo, setClearUndo] = useState<string | null>(null);

  const notesRef = useRef<HTMLDivElement>(null);
  const clearUndoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncNotes = (html?: string) => setNotes(html ?? notesRef.current?.innerHTML ?? '');
  const draft = useDraftSave(journalContentKey(notes, emotions, mistakes),
    () => mutation.mutateAsync({ tradeId: key, entry: { notes, emotions, mistakes } }));
  const { initialize, ready: notesReady, status: savedStatus, requestClose } = draft;

  useEffect(() => {
    // 初次開啟須等這次讀取完成，不能用舊快取提早解鎖。開始編輯後不再覆蓋草稿。
    if (notesReady || !isFetched || isFetching || isPaused || isError) return;
    const base = stored ?? emptyJournalEntry(lang);
    const cleanNotes = sanitizeNotes(base.notes);
    setEmotions(base.emotions);
    setMistakes(base.mistakes);
    setNotes(cleanNotes);
    initialize(journalContentKey(cleanNotes, base.emotions, base.mistakes), !!stored);
    if (notesRef.current) notesRef.current.innerHTML = cleanNotes;
  }, [isFetched, isFetching, isPaused, isError, stored, lang, notesReady, initialize]);

  useNoteViewport(notesRef, notesReady);

  // 鉛筆入口一開始就由面板鎖定筆記。載入完成才可續寫，移往其他操作後不搶焦點。
  useLayoutEffect(() => {
    const box = notesRef.current;
    if (!startWriting || !notesReady || !box || document.activeElement !== box) return;
    window.getSelection()?.collapse(box, box.childNodes.length);
  }, [startWriting, notesReady]);

  useImperativeHandle(ref, () => ({
    requestClose() {
      // Esc 和按下遮罩可能比 blur 早。先提交尚在輸入的標籤，讓存檔比對到最新內容。
      const input = [emotionInput.current, mistakeInput.current].find((el) => el === document.activeElement);
      if (input?.value.trim()) flushSync(() => input.blur());
      return requestClose();
    },
  }), [requestClose]);

  useEffect(() => () => {
    if (clearUndoTimerRef.current) clearTimeout(clearUndoTimerRef.current);
  }, []);

  const recovery = (
    <DraftRecovery draft={draft} compact={variant !== 'page'} notes={notes} onDiscard={onDiscard}
      pausedSource={isPaused && !notesReady ? t('state.journals') : undefined}
      onReload={isError && !isFetching && !notesReady ? () => void refetch() : undefined}
      details={[
        [trade.date, trade.sym, account].filter(Boolean).join(' · '),
        ...emotions,
        ...mistakes.filter((item) => item.checked).map((item) => item.label),
      ]} />
  );

  const sideLabel = trade.side === 'Long' ? t('side.long') : t('side.short');

  const emotionLabel = (emotion: string) =>
    MOOD_OPTIONS.some((mood) => mood === emotion) ? t(`journal.moods.${emotion}`) : emotion;

  const addEmotion = () => {
    const label = newEmotion.trim();
    const v = MOOD_OPTIONS.find((mood) => emotionLabel(mood) === label) ?? label;
    if (v && !emotions.some((e) => e === v || e === label)) setEmotions([...emotions, v]);
    setNewEmotion('');
  };
  const removeEmotion = (v: string) => setEmotions(emotions.filter((x) => x !== v));
  const toggleEmotion = (v: string) =>
    setEmotions(emotions.includes(v) ? emotions.filter((x) => x !== v) : [...emotions, v]);

  const addMistake = () => {
    const v = newMistake.trim();
    if (v && !mistakes.some((item) => item.label === v)) {
      setMistakes([...mistakes, { label: v, checked: false }]);
    }
    setNewMistake('');
  };
  const toggleMistake = (i: number) =>
    setMistakes(mistakes.map((m, idx) => (idx === i ? { ...m, checked: !m.checked } : m)));
  const removeMistake = (i: number) => setMistakes(mistakes.filter((_, idx) => idx !== i));

  const exec = (cmd: string) => {
    notesRef.current?.focus();
    document.execCommand(cmd);
    syncNotes();
  };

  const clearNotes = () => {
    const el = notesRef.current;
    if (!el) return;
    const html = el.innerHTML;
    // 沒有內容就沒什麼好清，也不要彈出「可復原」的假動作。
    if ((el.textContent ?? '').trim() === '' && countImagesInHtml(html) === 0) return;
    // 清空前留底：一次 misclick 不該毀掉一篇（尤其是虧損日的）反省。
    // 清空後 debounce 照樣把空內容存起來（刻意清空要能落地），復原則把留底
    // 寫回並觸發下一輪儲存——兩個方向都誠實。
    setClearUndo(html);
    if (clearUndoTimerRef.current) clearTimeout(clearUndoTimerRef.current);
    clearUndoTimerRef.current = setTimeout(() => setClearUndo(null), 8000);
    el.innerHTML = '';
    syncNotes();
  };

  const undoClear = () => {
    if (clearUndo === null) return;
    if (notesRef.current) notesRef.current.innerHTML = clearUndo;
    if (clearUndoTimerRef.current) clearTimeout(clearUndoTimerRef.current);
    setClearUndo(null);
    syncNotes();
  };

  const tags = [...new Set(trade.tags)];
  const charts = useNoteCharts(notesRef, notesReady, notes, syncNotes, trade.date, draft, {
    symbol: trade.sym, strategies: tags.filter(isStrategy).map(id => strategyLabel(id, t)), markerQuery,
  });

  const sideMark = <StatMark icon={trade.side === 'Long' ? 'arrowUpRight' : 'arrowDownRight'} label={sideLabel} />;
  const tilesBlock = (
    <div className={styles.tiles}>
      <Tile icon="enter" label={t('tradelog.colEntry')} value={PORTFOLIO ? twd(trade.entry, 2) : fmtPriceBySymbol(trade.entry, trade.sym, instruments)} />
      <Tile icon="exit" label={t('tradelog.colExit')} value={PORTFOLIO ? twd(trade.exit, 2) : fmtPriceBySymbol(trade.exit, trade.sym, instruments)} />
      <Tile icon="quantity" label={t('tradelog.colQty')} value={String(trade.qty)} />
      <Tile label={t(PORTFOLIO ? 'journal.lotReturn' : 'tradelog.colR')}
        value={PORTFOLIO ? simpleReturn([trade]) : formatR(trade.pnl, averageLoss)} />
    </div>
  );

  const tagsBlock = tags.length > 0 && (
    <Section label={[...new Set(tags.map(tag => t(tradeGroups[tradeGroup(tag)].title)))].join(' · ')}>
      <div className={styles.chips}>
        {tags.map(id => <TradeLabel key={id} id={id} className={styles.tagChip} showStrategyIcon />)}
      </div>
    </Section>
  );

  const labelKeyDown = (add: () => void) => (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    add();
  };

  const emotionField = (
    <label className={styles.addField} data-hint={t('journal.addEmotion')}>
      <Icon name="plus" size={16} />
      <input
        ref={emotionInput}
        aria-label={t('journal.addEmotion')}
        value={newEmotion}
        onChange={(e) => setNewEmotion(e.target.value)}
        onKeyDown={labelKeyDown(addEmotion)}
        onBlur={addEmotion}
      />
    </label>
  );
  const mistakeField = (
    <label className={styles.addField} data-hint={t('journal.addMistake')}>
      <Icon name="plus" size={16} />
      <input
        ref={mistakeInput}
        aria-label={t('journal.addMistake')}
        value={newMistake}
        onChange={(e) => setNewMistake(e.target.value)}
        onKeyDown={labelKeyDown(addMistake)}
        onBlur={addMistake}
      />
    </label>
  );

  // 舊筆記可能儲存翻譯後的標籤，切換狀態沿用原值，不在開啟時自動改寫。
  const emotionOptions = MOOD_OPTIONS.map((mood) => {
    const label = emotionLabel(mood);
    return !emotions.includes(mood) && emotions.includes(label) ? label : mood;
  });
  const emotionExtras = emotions.filter((e) => !emotionOptions.includes(e));
  const emotionsBlock = (
    <Section label={t('journal.emotions')}>
      <div className={styles.faces}>
        {emotionOptions.map((emo, index) => (
          <button
            key={emo}
            type="button"
            className={styles.emoToggle}
            aria-label={emotionLabel(emo)}
            aria-pressed={emotions.includes(emo)}
            onClick={() => toggleEmotion(emo)}
          >
            <MoodGlyph mood={MOOD_OPTIONS[index]} />
          </button>
        ))}
      </div>
      <div className={styles.chipToggleWrap}>
        {emotionExtras.map((emo) => (
          <span key={emo} className={styles.emotionChip}>
            {emotionLabel(emo)}
            <ActionButton size="sm" icon="close" label={t('journal.removeEmotion', { label: emotionLabel(emo) })}
              onClick={() => {
                removeEmotion(emo);
                emotionInput.current?.focus();
              }} />
          </span>
        ))}
        {emotionField}
      </div>
    </Section>
  );
  const mistakesBlock = (
    <Section icon="flag" label={t('journal.mistakes')}>
      <div className={styles.chipToggleWrap}>
        {mistakes.map((m, i) => (
          <span key={i} className={`${styles.mistakeToggle} ${m.checked ? styles.mistakeToggleOn : ''}`}>
            <button type="button" className={styles.mistakeText} aria-pressed={m.checked} onClick={() => toggleMistake(i)}>
              <span className={styles.checkSlot}><Icon name="check" size={13} /></span>
              <span>{m.label}</span>
            </button>
            {(variant !== 'sheet' || !defaultMistakes.has(m.label)) && (
              <button
                type="button"
                className={styles.removeCustom}
                aria-label={t('journal.removeMistake', { label: m.label })}
                onClick={() => {
                  removeMistake(i);
                  mistakeInput.current?.focus();
                }}
              >
                <Icon name="close" size={13} />
              </button>
            )}
          </span>
        ))}
        {mistakeField}
      </div>
    </Section>
  );

  const notesBlock = (
    <Section
      label={t('journal.notes')}
      right={
        !notesReady && isPaused ? null : !notesReady && !isError ? (
          <span className={styles.loading} role="status">
            <Icon name="spinner" size={17} />
            <span className="sr-only">{t('journal.loading')}</span>
          </span>
        ) : !notesReady && isError ? (
          <span className={styles.savedStatus} style={{ color: 'var(--red)' }} role="alert">
            {t('journal.loadFailed')}
          </span>
        ) : // idle（從未儲存過）時不渲染任何狀態——空的比錯的好。
        savedStatus === 'idle' ? null : (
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
        )
      }
    >
      <div className={styles.toolbar}>
        {charts.tool}
        <ActionButton icon="trash" size="sm" label={t('journal.clear')} onClick={clearNotes} disabled={!notesReady} />
        <span className={styles.toolDivider} />
        <NoteFormatButtons className={styles.toolIcon} disabled={!notesReady} onFormat={exec} underline />
        <span className={styles.toolDivider} />
        <span className={styles.fontTools}>
          <button
            type="button"
            className={styles.toolIcon}
            aria-label={t('journal.smaller')}
            onClick={() => setFontSize((s) => s - 1)}
            disabled={!notesReady || fontSize <= 11}
          ><Icon name="minus" size={16} /></button>
          <span className={styles.fontSize} aria-live="polite">{fontSize}</span>
          <button
            type="button"
            className={styles.toolIcon}
            aria-label={t('journal.larger')}
            onClick={() => setFontSize((s) => s + 1)}
            disabled={!notesReady || fontSize >= 24}
          ><Icon name="plus" size={16} /></button>
        </span>
      </div>
      <div
        ref={notesRef}
        className={`${styles.editor} ${charts.preview}`}
        style={{ fontSize }}
        data-initial-focus={startWriting || undefined}
        tabIndex={startWriting ? 0 : undefined}
        contentEditable={notesReady}
        role="textbox"
        aria-multiline="true"
        aria-readonly={!notesReady}
        aria-label={t('journal.tradeNotes')}
        suppressContentEditableWarning
        onInput={() => syncNotes()}
        {...charts.editor}
        data-placeholder={notesReady || isPaused || isError ? undefined : t('journal.loading')}
        aria-busy={!notesReady}
      />
      {clearUndo !== null && (
        <div className={styles.clearNotice} role="status">
          <span>{t('journal.cleared')}</span>
          <ActionButton icon="undo" tone="soft" label={t('journal.undo')} onClick={undoClear} />
        </div>
      )}
    </Section>
  );

  // 所有分頁一律掛載、以 CSS 顯隱切換，避免筆記 contentEditable 卸載造成內容遺失。
  if (variant === 'sheet') {
    const badgeStyle =
      trade.side === 'Long'
        ? { background: 'var(--long-badge-bg)', color: 'var(--long-badge-ink)' }
        : { background: 'var(--short-badge-bg)', color: 'var(--short-badge-ink)' };
    const tabs: { key: SheetTab; label: string }[] = [
      { key: 'notes', label: t('journal.notes') },
      { key: 'emotions', label: t('journal.emotions') },
      { key: 'entry', label: t('journal.tabEntryExit') },
    ];
    return (
      <div className={styles.sheet}>
        {recovery}
        {/* 交易摘要卡 */}
        <div className={styles.summaryCard}>
          <div className={styles.summaryCardLeft}>
            <span className={`${styles.summaryBadge} mono`} style={badgeStyle}>
              {sideMark}
            </span>
            <div className={styles.summaryCardInfo}>
              <div className={styles.summaryCardSym}>{trade.sym}</div>
              <div className={styles.summaryCardMeta}>
                {[fmtFullDate(trade.date, lang), account].filter(Boolean).join(' · ')}
              </div>
            </div>
          </div>
          <div className={`${styles.summaryCardPnl} mono`} style={{ color: pnlColor(trade.pnl) }}>
            {journalMoney(trade.pnl)}
          </div>
        </div>

        {/* 分頁切換 */}
        <div className={styles.tabBar} role="tablist" aria-label={t('journal.title')}>
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              {...sheet.button(tab.key)}
              aria-label={tab.label}
              className={`${styles.tab} ${sheetTab === tab.key ? styles.tabActive : ''}`}
            >
              {tab.key === 'emotions' ? <MoodGlyph mood="Calm" /> : <Icon name={tab.key === 'notes' ? 'notebook' : 'trades'} size={22} />}
            </button>
          ))}
        </div>

        {/* 分頁內容（全部掛載，非作用中以 display:none 隱藏） */}
        <div className={styles.panel} {...sheet.panel('entry')} tabIndex={0}>
          {tilesBlock}
          {tagsBlock}
        </div>
        <div className={styles.panel} {...sheet.panel('emotions')}>
          {notesReady && emotionsBlock}
          {notesReady && mistakesBlock}
        </div>
        <div className={styles.panel} {...sheet.panel('notes')}>
          {notesBlock}
        </div>
      </div>
    );
  }

  return (
    <div className={variant === 'page' ? styles.pageVariant : undefined}>
      {recovery}
      {/* Trade summary */}
      <div className={styles.summary}>
        <div>
          <div className={styles.summaryDate}>
            {fmtFullDate(trade.date, lang)}
          </div>
          <div className={styles.summaryMeta}>
            {sideMark} <span>{[trade.sym, account].filter(Boolean).join(' · ')}</span>
          </div>
        </div>
        <div className={styles.summaryPnl} style={{ color: pnlColor(trade.pnl) }}>
          {journalMoney(trade.pnl)}
        </div>
      </div>

      {tilesBlock}
      <div className={styles.workspace}>
        {notesBlock}
        <div>
          {notesReady && emotionsBlock}
          {notesReady && mistakesBlock}
          {tagsBlock}
        </div>
      </div>
    </div>
  );
});

function Tile({ icon, label, value }: { icon?: IconName; label: string; value: string }) {
  return (
    <div className={styles.tile} data-hint={icon ? label : undefined}>
      <div className={styles.tileLabel}>{icon ? <StatMark icon={icon} label={label} /> : label}</div>
      <div className={styles.tileValue}>{value}</div>
    </div>
  );
}

function Section({ label, icon, right, children }: {
  label: string;
  icon?: IconName;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className={styles.section} role="group" aria-label={label}>
      {(icon || right !== undefined) && (
        <div className={styles.sectionHeader} data-hint={icon ? label : undefined}>
          {icon && <Icon name={icon} size={17} />}
          {right}
        </div>
      )}
      {children}
    </div>
  );
}
