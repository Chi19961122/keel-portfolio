import { TradeLabel } from '@/features/trades/TradeLabel';
import { strategyLabel } from '@/lib/strategy';
import { StatMark } from '@/components/StatMark/StatMark';
import { PageHeading } from '@/components/PageHeading/PageHeading';
import { ActionButton } from '@/components/Icon/ActionButton';
import { InlineDailySummary } from './DailySummaryEditor';
import { useMonthSwipe } from '@/features/calendar/useMonthSwipe';
import { useCalendarNavigation } from '@/features/calendar/useCalendarNavigation';
import { ChooseMonth } from '@/components/Topbar/OverviewMonth';
import { JournalWeek } from './JournalWeek';
import { Pager } from '@/components/Pager/Pager';
import { SearchField } from '@/components/SearchField/SearchField';
import { useJournalText } from '@/features/journal/useJournalText';
import { useListState } from '@/app/ListScope';
import { loadIssue } from '@/lib/loadIssue';
import { LoadNotice } from '@/components/QueryState/QueryState';
import { pnlColor } from '@/lib/outcomes';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTabs } from '@/components/Tabs/useTabs';
import { Icon } from '@/components/Icon/Icon';
import { useAccountDirectory } from '@/features/settings/useAccountLabels';
import { AccountName } from '@/features/settings/AccountName';
import type { AccountNames } from '@/lib/accountLabel';
import { useTrades } from '@/features/trades/useTrades';
import { useAllJournals } from '@/features/journal/useAllJournals';
import { useDailySummaries } from '@/features/journal/useDailySummaries';
import { useUiStore } from '@/store/uiStore';
import {
  groupJournalFeedByDay,
  dayStatsByDate,
  paginateJournal,
  buildJournalCalendar,
  type FeedFilter,
  type JournalDayGroup,
  type JournalCalendarMonth,
  type TradeFeedItem,
} from '@/lib/journalFeed';
import { DateRangePicker, QuickRangePills } from '@/components/DateRangePicker/DateRangePicker';
import { useLocalDate } from '@/lib/useLocalDate';
import { EMPTY_RANGE, isoInRange, resolveDateRange, type DateSelection } from '@/lib/dateRange';
import { journalMoney, simpleReturn } from './amounts';
import { fmtFullDate, fmtShortDate, fmtMonthYear } from '@/lib/format';
import { toMetricsLang } from '@/i18n';
import { todayISO, parseISODate } from '@/lib/today';
import { PORTFOLIO } from '@/lib/apiConfig';
import { currentReviewDate, latestTradeDate } from '@/lib/calendarMonth';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { useAverageLoss } from '@/features/trades/useAverageLoss';
import { formatR } from '@/lib/tradeForm';
import { MOOD_OPTIONS, WARNING_MOODS } from '@/lib/dailySummary';
import type { Trade } from '@/types/trade';
import { JournalModal } from './JournalModal';
import styles from './JournalFeedPage.module.css';

const FILTERS: FeedFilter[] = ['all', 'daily', 'trade'];
const FILTER_LABEL: Record<FeedFilter, string> = {
  all: 'journal.filterAll',
  daily: 'journal.filterDaily',
  trade: 'journal.filterTrade',
};

/** 週標（迷你月曆：單字母 / 單字；星期名：day group 表頭）。 */
const WEEKDAY_MINI_EN = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const WEEKDAY_MINI_ZH = ['日', '一', '二', '三', '四', '五', '六'];
const WEEKDAY_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAY_ZH = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];

interface MonthRef {
  year: number;
  month: number;
}

const initialFeed = {
  page: 0, pageScope: '',
  query: '', filter: 'all' as FeedFilter, dateRange: EMPTY_RANGE as DateSelection, selectedDate: null as string | null,
  viewMonthOverride: null as MonthRef | null,
};

function monthFromISO(iso: string): MonthRef {
  const d = parseISODate(iso);
  return { year: d.getFullYear(), month: d.getMonth() };
}

function shiftMonth({ year, month }: MonthRef, delta: number): MonthRef {
  const d = new Date(year, month + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() };
}

/**
 * Journal feed「帳簿時間軸」版面（A′）：feed 按日分組（新→舊），
 * 左欄迷你月曆導覽（桌面 >900px；≤900 收合為頂部橫捲日期 pills）。
 * 篩選 All / Daily / Per-trade 過濾分組內項目型別，整組空則隱藏。
 */
export function JournalFeedPage() {
  const { t, i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  const { names: accounts } = useAccountDirectory();
  const activeAccountIds = useUiStore((s) => s.activeAccountIds);
  const openDailySummary = useUiStore((s) => s.openDailySummary);
  const setTab = useUiStore((s) => s.setTab);
  const openDayPage = useUiStore((s) => s.openDayPage);
  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)');

  const [feed, update] = useListState(initialFeed);
  const { filter, dateRange: selection, selectedDate, viewMonthOverride, query } = feed;
  const asOf = useLocalDate();
  const dateRange = useMemo(() => resolveDateRange(selection, asOf), [selection, asOf]);
  const keyword = query.trim().replace(/\s+/g, ' ');
  const writingDate = useUiStore((s) => s.journalWritingDate);
  const setWritingDate = useUiStore((s) => s.setJournalWritingDate);
  const resetPosition = (change: Partial<typeof initialFeed>) => {
    setWritingDate(null);
    update({ page: 0, selectedDate: null, viewMonthOverride: null, ...change });
  };
  const feedTabs = useTabs(FILTERS, filter, (value) => resetPosition({ filter: value }));
  const setDateRange = (range: DateSelection) => resetPosition({ dateRange: range });
  const [focus, setFocus] = useState<{ date: string; trigger: HTMLButtonElement }>();
  const [journalTrade, setJournalTrade] = useState<Trade | null>(null);

  const tradeQuery = useTrades(activeAccountIds);
  const journalQuery = useAllJournals();
  const dailyQuery = useDailySummaries();
  const { data: trades = [] } = tradeQuery;
  const { data: journals = [] } = journalQuery;
  const { data: dailies = [] } = dailyQuery;
  const searching = !!keyword;
  const needTrade = useMemo(() => {
    if (!searching || filter === 'daily') return false;
    const visibleIds = new Set(trades.filter((tr) => isoInRange(tr.date, dateRange)).map((tr) => tr.id));
    return journals.some((j) => j.noteTruncated && visibleIds.has(j.tradeId));
  }, [searching, filter, trades, dateRange, journals]);
  const needDaily = useMemo(() => searching && filter !== 'trade'
    && dailies.some((d) => d.noteTruncated && isoInRange(d.entryDate, dateRange)),
  [searching, filter, dailies, dateRange]);
  const text = useJournalText(activeAccountIds, needTrade, needDaily);
  const tradeText = needTrade ? text.trade.data : undefined;
  const dailyText = needDaily ? text.daily.data : undefined;
  const issue = loadIssue({
    [t('state.trades')]: tradeQuery,
    [t('state.journals')]: journalQuery,
    [t('state.daily')]: dailyQuery,
    ...(needTrade && { [t('state.longTradeNotes')]: text.trade }),
    ...(needDaily && { [t('state.longDailyNotes')]: text.daily }),
  });

  const moodLabel = useCallback((mood: string) => MOOD_OPTIONS.some((name) => name === mood)
    ? t(`journal.moods.${mood}`) : mood, [t]);
  const groups = useMemo(
    () => groupJournalFeedByDay({ trades, journals, dailies, filter, range: dateRange,
      search: { query: keyword, dailyText, tradeText, moodLabel, strategyLabel: id => strategyLabel(id, t) } }),
    [trades, journals, dailies, filter, dateRange, keyword, dailyText, tradeText, moodLabel, t],
  );
  const { pages, firstPage, total } = useMemo(() => paginateJournal(groups), [groups]);
  const pageScope = JSON.stringify([[...activeAccountIds].sort(), dateRange.from, dateRange.to]);
  const last = Math.max(0, pages.length - 1);
  const allDates = !dateRange.from && !dateRange.to;
  const filtered = filter !== 'all' || !allDates || searching;
  // 補寫的日期第一次儲存時可能被排到後面的頁次。跟著日期移動，保留原編輯節點和選取範圍。
  const selectedWriter = !filtered ? writingDate : null;
  const page = selectedWriter ? firstPage.get(selectedWriter) ?? 0
    : pageScope === feed.pageScope ? Math.min(feed.page, last) : 0;
  const current = pages[page];
  const latest = useMemo(() => PORTFOLIO ? latestTradeDate(trades, asOf) : '', [trades, asOf]);
  const writing = !filtered && page === 0 ? currentReviewDate(asOf, latest, selectedWriter) : selectedWriter;
  // 書寫中的日期獨立於已儲存筆數。第一筆儲存成功時沿用同一個編輯器與游標。
  const days = useMemo(() => {
    const visible = current?.days ?? [];
    if (!writing) return visible;
    const existing = visible.find((day) => day.date === writing);
    const sheet: JournalDayGroup & { continued?: boolean } = existing ?? {
      date: writing, weekday: parseISODate(writing).getDay(),
      stats: dayStatsByDate(trades).get(writing) ?? { trades: 0, winRate: 0, pnl: 0 }, daily: null, tradeItems: [],
    };
    return [sheet, ...visible.filter((day) => day !== existing)];
  }, [current, writing, trades]);
  const activeDate = selectedDate && days.some((g) => g.date === selectedDate)
    ? selectedDate : days[0]?.date ?? null;

  // 月曆檢視月份：預設落在目前檢視日的月份，否則今天的月份；‹ › 覆寫。
  // 初始書寫頁留給今天，側欄優先顯示已有紀錄的月份，選日後才跟著選擇走。
  const defaultMonth = monthFromISO(selectedDate ?? selectedWriter ?? current?.days[0]?.date ?? activeDate ?? asOf);
  const viewMonth = viewMonthOverride ?? defaultMonth;

  const calData = useMemo(
    () => buildJournalCalendar({ trades, journals, dailies, year: viewMonth.year, month: viewMonth.month }),
    [trades, journals, dailies, viewMonth.year, viewMonth.month],
  );

  const groupRefs = useRef(new Map<string, HTMLDivElement>());
  const results = useRef<HTMLDivElement>(null);
  const moveTo = useRef<string | null>(null);
  const scrollToDay = (date: string) => {
    const target = firstPage.get(date);
    // 小月曆也顯示其他頁的日期。只有被目前條件排除的日期才開當日頁。
    if (target === undefined) {
      openDayPage(date);
      return;
    }
    moveTo.current = date;
    update({ page: target, pageScope, selectedDate: date });
  };
  const selectDay = (date: string, trigger: HTMLButtonElement) => {
    if (filtered) return scrollToDay(date);
    trigger.focus({ preventScroll: true });
    setFocus({ date, trigger });
    setWritingDate(date);
    update({ page: firstPage.get(date) ?? 0, pageScope, selectedDate: date, viewMonthOverride: null });
  };
  const changePage = (target: number) => {
    moveTo.current = 'page';
    resetPosition({ page: target, pageScope });
  };
  useLayoutEffect(() => {
    const target = moveTo.current;
    if (!target) return;
    moveTo.current = null;
    const node = target === 'page' ? results.current : groupRefs.current.get(target);
    node?.focus({ preventScroll: true });
    node?.scrollIntoView({ behavior: reduceMotion || target === 'page' ? 'instant' : 'smooth', block: 'start' });
  });
  const nav = (announce: boolean) => last > 0 && (
    <div className={styles.pageNav}>
      <Pager start={current.start} end={current.end} page={page} last={last} total={total}
        onPage={changePage} announce={announce} />
    </div>
  );

  const isEmpty = groups.length === 0;
  const narrow = useMediaQuery('(max-width: 900px)');
  const [expanded, setExpanded] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const penRef = useRef<HTMLButtonElement>(null);
  const toggleCalendar = useRef(false);
  const showFilters = filtered || searchOpen;
  useLayoutEffect(() => {
    if (!toggleCalendar.current) return;
    toggleCalendar.current = false;
    toggleRef.current?.focus({ preventScroll: true });
  }, [expanded]);
  const closeSearch = () => {
    if (filtered) resetPosition(initialFeed);
    setSearchOpen(false);
    penRef.current?.focus({ preventScroll: true });
  };
  const browseMonth = (value: string) => update({ viewMonthOverride: monthFromISO(value) });

  return (
    <div className={styles.wrap}>
      <PageHeading className={styles.head} title={t('nav.journal')} scene="journal" detail={!issue && (
        <StatMark icon="notebook" label={t('journal.calEntries', { count: total })}>{total}</StatMark>
      )}>
        {isEmpty && !filtered && !issue && (
          <ActionButton label={t('journal.feedEmptyOpenLog')} icon="trades" tone="soft" onClick={() => setTab('tradelog')} />
        )}
        {narrow && showFilters && (
          <ActionButton label={t('journal.closeSearch')} icon="close" tone="soft" onClick={closeSearch} />
        )}
        {/* 空筆記本在桌機仍可指定日期範圍。窄螢幕只在有筆記或已套用條件時提供搜尋。 */}
        <div className={styles.toolbar} hidden={narrow && isEmpty && !showFilters}
          data-compact={(narrow && !showFilters) || undefined}>
          <div className={styles.filters} role="tablist" aria-label={t('journal.title')}>
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                {...feedTabs.button(f, true)}
                aria-label={t(FILTER_LABEL[f])}
                className={`${styles.filterPill} ${filter === f ? styles.filterActive : ''}`}
              >
                <Icon name={f === 'all' ? 'list' : f === 'daily' ? 'sun' : 'trades'} size={20} />
              </button>
            ))}
          </div>

          {/* 日期範圍：沿用 TradeLog 的 DateRangePicker（自訂起訖）＋快速範圍膠囊（全部/今天/本週/本月/本季）。
              只過濾 feed 的日分組；迷你月曆導覽與左欄月統計不受影響。 */}
          <div className={styles.rangeControls}>
            <QuickRangePills value={selection} onApply={setDateRange} />
            <DateRangePicker
              value={dateRange}
              onApply={setDateRange}
              onClear={() => setDateRange(EMPTY_RANGE)}
            />
          </div>

          <div className={styles.search} onFocus={() => { if (narrow) setSearchOpen(true); }}>
            <SearchField label={t('journal.searchLabel')}
              description={t('journal.searchHint')} value={query}
              onChange={(value) => resetPosition({ query: value })} />
          </div>
        </div>
        <ActionButton ref={penRef} label={t('journal.writeSummary')} aria-description={fmtFullDate(writing ?? asOf, lang)}
          icon="pencil" tone="primary" size="lg" onClick={() => openDailySummary(writing ?? todayISO())} />
      </PageHeading>

      {keyword && !issue && (
        <div className={styles.searchCount} role="status">
          {t('journal.searchCount', { count: total })}
        </div>
      )}

      <div {...feedTabs.panel()} tabIndex={0}>
        {issue && <LoadNotice issue={issue} />}
        {/* 已選書寫日不依賴摘要。同步讀取全文，等清單到齊才顯示，沿用同一份編輯器與草稿。 */}
        {issue && (issue.kind !== 'loading' || !writing) ? null : isEmpty && filtered ? (
          <div className={styles.empty}>
            <div className={styles.emptyTitle}>{t('journal.noMatch')}</div>
            <ActionButton icon="reset" tone="soft" onClick={() => resetPosition(initialFeed)} label={t('journal.resetFilters')} />
          </div>
        ) : (
          <div className={styles.body} hidden={!!issue}>
            {!issue && <aside className={styles.sidebar} data-week={!!writing || undefined}>
              {narrow && writing && !expanded ? (
                <JournalWeek toggleRef={toggleRef} date={writing} today={asOf} entries={firstPage} onChoose={selectDay}
                  onExpand={(anchor) => { toggleCalendar.current = true; browseMonth(anchor); setExpanded(true); }} />
              ) : <MiniCalendar
                onPick={browseMonth}
                toggleRef={toggleRef}
                onCollapse={narrow && writing ? () => { toggleCalendar.current = true; setExpanded(false); } : undefined}
                lang={lang}
                cal={calData}
                activeDate={activeDate}
                onShift={(delta) => {
                  const next = shiftMonth(viewMonth, delta);
                  if (next.year >= 1000 && next.year <= 9999) update({ viewMonthOverride: next });
                }}
                onDayClick={(iso, trigger) => {
                  // 收起整月會卸載原按鈕。先把焦點交給常駐鉛筆，仍由編輯器判斷載入後能否接手。
                  if (narrow && writing && penRef.current) {
                    setExpanded(false);
                    selectDay(iso, penRef.current);
                  } else selectDay(iso, trigger);
                }}
                today={!filtered ? asOf : undefined}
                entriesLabel={[
                  t('journal.calDays', { count: calData.days.length }),
                  t('journal.calEntries', { count: calData.entryCount }),
                ].join(' · ')}
                scopeLabel={t('journal.calScope')}
                netPnlLabel={t(calData.hasLegacyPnl ? 'tradeForm.booked' : 'journal.calNetPnl')}
                prevLabel={t('journal.calPrevMonth')}
                nextLabel={t('journal.calNextMonth')}
              />}
            </aside>}

            <div className={styles.main} ref={results} tabIndex={-1}
              role="region" aria-label={current ? t('journal.pageResults', { from: current.start + 1, to: current.end, total }) : t('journal.feedEmpty')}>
              {nav(true)}
              {!writing && days.length > 1 && <div className={styles.datePills}>
                {days.map((g) => (
                  <button
                    key={g.date}
                    type="button"
                    className={`${styles.datePill} ${g.date === activeDate ? styles.datePillActive : ''} mono`}
                    aria-pressed={g.date === activeDate}
                    onClick={(event) => selectDay(g.date, event.currentTarget)}
                  >
                    {fmtShortDate(g.date, lang)}
                  </button>
                ))}
              </div>}
              <div className={styles.feed}>
                {(issue ? days.slice(0, 1) : days).map((g) => (
                  <DayGroup
                    key={g.date}
                    group={g}
                    writer={g.date === writing
                      ? <InlineDailySummary date={g.date} focusFrom={focus?.date === g.date ? focus : undefined} />
                      : undefined}
                    accounts={activeAccountIds.length > 1 ? accounts : undefined}
                    lang={lang}
                    t={t}
                    moodLabel={moodLabel}
                    registerRef={(el) => {
                      if (el) groupRefs.current.set(g.date, el);
                      else groupRefs.current.delete(g.date);
                    }}
                    onOpenDaily={openDailySummary}
                    onOpenDay={openDayPage}
                    onOpenTrade={setJournalTrade}
                    keyword={keyword}
                    continued={g.continued}
                    showDailyAdd={filter !== 'trade' && !keyword && !g.continued}
                  />
                ))}
              </div>
              {nav(false)}
            </div>
          </div>
        )}
      </div>

      <JournalModal startWriting markerQuery={keyword} open={journalTrade !== null} onClose={() => setJournalTrade(null)} trade={journalTrade} />
    </div>
  );
}

/** 迷你月曆導覽（桌面左欄）。 */
function MiniCalendar({
  lang,
  cal,
  activeDate,
  today,
  onShift,
  onPick,
  toggleRef,
  onCollapse,
  onDayClick,
  entriesLabel,
  scopeLabel,
  netPnlLabel,
  prevLabel,
  nextLabel,
}: {
  lang: 'en' | 'zh';
  cal: JournalCalendarMonth;
  activeDate: string | null;
  today?: string;
  onShift: (delta: number) => void;
  onPick: (month: string) => void;
  toggleRef: React.RefObject<HTMLButtonElement>;
  onCollapse?: () => void;
  onDayClick: (date: string, trigger: HTMLButtonElement) => void;
  entriesLabel: string;
  scopeLabel: string;
  netPnlLabel: string;
  prevLabel: string;
  nextLabel: string;
}) {
  const { t } = useTranslation();
  const weekdays = lang === 'zh' ? WEEKDAY_MINI_ZH : WEEKDAY_MINI_EN;
  // 依「有日記日子」建立查表。
  const [pivot, setPivot] = useState('');
  const choose = (iso: string) => {
    setPivot(iso);
    const dest = monthFromISO(iso);
    const gap = (dest.year - cal.year) * 12 + dest.month - cal.month;
    if (gap) onShift(gap);
  };
  const { year, month } = cal;
  const local = [pivot, activeDate].find((iso) => {
    if (!iso) return false;
    const ref = monthFromISO(iso);
    return ref.year === year && ref.month === month;
  });
  const nav = useCalendarNavigation(year, month, local ? Number(local.slice(8)) : null, choose);
  const swipe = useMonthSwipe((delta) => onShift(delta));
  const byDay = new Map(cal.days.map((d) => [d.day, d]));

  const firstWeekday = new Date(cal.year, cal.month, 1).getDay();
  const daysInMonth = new Date(cal.year, cal.month + 1, 0).getDate();
  const cells: (number | null)[] = [];
  for (let i = 0; i < firstWeekday; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);

  const mm = String(cal.month + 1).padStart(2, '0');

  return (
    <div className={styles.cal}>
      <div className={styles.calHead}>
        <div className={styles.calMonth}>
          <ChooseMonth month={`${year}-${mm}`} label={lang === 'zh' ? `${year} / ${mm}` : fmtMonthYear(year, month, lang)}
            onPick={onPick} reset={() => onPick(todayISO())} />
        </div>
        <div className={styles.calNav}>
          {today && (
            <ActionButton size="sm" icon="target" label={fmtFullDate(today, lang)}
              onClick={(event) => { setPivot(today); onDayClick(today, event.currentTarget); }} />
          )}
          <ActionButton size="sm" onClick={() => onShift(-1)} label={prevLabel} icon="chevronLeft"
            disabled={year === 1000 && month === 0} />
          <ActionButton size="sm" onClick={() => onShift(1)} label={nextLabel} icon="chevronRight"
            disabled={year === 9999 && month === 11} />
          {onCollapse && <ActionButton ref={toggleRef} aria-expanded="true" size="sm" icon="chevronUp" onClick={onCollapse} label={t('journal.showWeek')} />}
        </div>
      </div>

      <div className={styles.calGrid} {...nav.grid} {...swipe}>
        {weekdays.map((w, i) => (
          <div key={i} className={styles.calWeekday}>
            {w}
          </div>
        ))}
        {cells.map((d, i) => {
          if (d === null) return <div key={`b${i}`} className={styles.calCell} />;
          const entry = byDay.get(d);
          const iso = `${cal.year}-${mm}-${String(d).padStart(2, '0')}`;
          const isSelected = iso === activeDate;
          return (
            <button
              key={iso}
              {...nav.day(d)}
              type="button"
              className={`${styles.calDay} ${entry ? styles.calDayEntry : ''} ${isSelected ? styles.calDaySelected : ''} mono`}
              data-tone={entry?.pnl ? (entry.positive ? 'green' : 'red') : undefined}
              aria-current={today === iso ? 'date' : undefined}
              aria-pressed={isSelected}
              aria-label={entry ? `${iso} · ${journalMoney(entry.pnl)}` : iso}
              data-return-focus={`day-${iso}`}
              onClick={(event) => { setPivot(iso); onDayClick(iso, event.currentTarget); }}
            >
              {d}
            </button>
          );
        })}
      </div>

      {cal.days.length > 0 && <div className={styles.calStats}>
        <div className={styles.calStat}>
          <span className={styles.calStatLabel}>{entriesLabel}</span>
        </div>
        <div className={styles.calStat}>
          <span className={styles.calStatLabel}>{netPnlLabel}</span>
          <span
            className={`${styles.calStatValue} mono`}
            style={{ color: pnlColor(cal.netPnl) }}
          >
            {journalMoney(cal.netPnl)}
          </span>
        </div>
        <div className={styles.calScope}>{scopeLabel}</div>
      </div>}
    </div>
  );
}

/** 單日分組：表頭 + 每日總結 + 單筆日記卡。 */
function DayGroup({
  group,
  writer,
  accounts,
  lang,
  t,
  moodLabel,
  registerRef,
  onOpenDaily,
  onOpenDay,
  onOpenTrade,
  showDailyAdd,
  continued,
  keyword,
}: {
  keyword: string;
  group: JournalDayGroup;
  writer?: React.ReactNode;
  accounts?: ReadonlyMap<string, AccountNames>;
  lang: 'en' | 'zh';
  t: (k: string, o?: Record<string, unknown>) => string;
  moodLabel: (mood: string) => string;
  registerRef: (el: HTMLDivElement | null) => void;
  onOpenDaily: (date: string, markerQuery?: string) => void;
  /** 點日期表頭：進入該日的整頁當日頁。 */
  onOpenDay: (date: string) => void;
  onOpenTrade: (trade: Trade) => void;
  /** Per-trade 篩選下 group.daily 恆為 null（含已有總結的日子），不能顯示補寫入口。 */
  showDailyAdd: boolean;
  continued?: boolean;
}) {
  const weekdayName = (lang === 'zh' ? WEEKDAY_ZH : WEEKDAY_EN)[group.weekday];
  const { stats } = group;

  return (
    <section className={styles.dayGroup} ref={registerRef} tabIndex={-1} aria-label={fmtFullDate(group.date, lang)}>
      <header className={styles.dayHead}>
        <button type="button" className={styles.dayHeadLeft} data-return-focus={group.date} onClick={() => onOpenDay(group.date)}>
          <span className={styles.dayDate}>{fmtFullDate(group.date, lang)}</span>
          <span className={styles.dayWeekday}>{weekdayName}</span>
          {continued && <span className={styles.continued}>{t('journal.continued')}</span>}
        </button>
        {stats.trades > 0 ? (
          <span className={`${styles.dayStats} mono`}>
            {(keyword || continued) && <span>{t('journal.fullDay')} </span>}
            <StatMark icon="trades" label={t('journal.dayTrades', { count: stats.trades })}>{stats.trades}</StatMark>
            <span className={styles.dayStatsDot}>·</span>
            {!PORTFOLIO && <>{stats.winRate}%<span className={styles.dayStatsDot}>·</span></>}
            <span style={{ color: pnlColor(stats.pnl) }}>{journalMoney(stats.pnl)}</span>
          </span>
        ) : (
          <span className={styles.dayNoTrades}>{t('journal.noTradesDay')}</span>
        )}
      </header>

      <div className={styles.dayItems}>
        {writer}
        {!writer && showDailyAdd && !group.daily && stats.trades > 0 && (
          <ActionButton icon="pencil" tone="soft" label={t('journal.writeSummary')}
            aria-description={fmtFullDate(group.date, lang)} onClick={() => onOpenDaily(group.date)} />
        )}
        {!writer && group.daily && (
          <button type="button" className={styles.daily} onClick={() => onOpenDaily(group.date, keyword)}>
            <div className={styles.dailyTop}>
              <Icon name="pencil" size={17} />
              <span className="sr-only">{t('journal.dailyTitle')}</span>
              {!!group.daily.screenshotCount && <span className={styles.cardShots} role="img"
                aria-label={t('journal.screenshots', { count: group.daily.screenshotCount })}>
                <Icon name="image" size={13} />{group.daily.screenshotCount}
              </span>}
              {group.daily.mood && (
                <span
                  className={`${styles.moodBadge} ${
                    WARNING_MOODS.has(group.daily.mood) ? styles.moodWarn : styles.moodPos
                  }`}
                >
                  {highlight(moodLabel(group.daily.mood), keyword)}
                </span>
              )}
            </div>
            {group.daily.snippet && <p className={styles.dailyBody}>{highlight(group.daily.snippet, keyword)}</p>}
          </button>
        )}

        {group.tradeItems.map((item) => (
          <TradeCard
            key={item.trade.id}
            item={item}
            keyword={keyword}
            moodLabel={moodLabel}
            account={accounts?.get(item.trade.accountId)}
            t={t}
            onOpen={onOpenTrade}
          />
        ))}
      </div>
    </section>
  );
}

/** 直接組合文字節點，搜尋符號與筆記內容都不當 HTML 解析。 */
function highlight(value: string, keyword: string) {
  if (!keyword) return value;
  const index = value.toLowerCase().indexOf(keyword.toLowerCase());
  if (index < 0) return value;
  const end = index + keyword.length;
  return <>{value.slice(0, index)}<mark>{value.slice(index, end)}</mark>{value.slice(end)}</>;
}

/** 單筆日記卡。 */
export function TradeCard({
  item,
  keyword = '',
  moodLabel = (value) => value,
  account,
  t,
  onOpen,
}: {
  item: TradeFeedItem;
  keyword?: string;
  moodLabel?: (mood: string) => string;
  account?: AccountNames;
  t: (k: string, o?: Record<string, unknown>) => string;
  onOpen: (trade: Trade) => void;
}) {
  // R 值（2026-07 改版：pnl ÷ 使用者全部歷史平均虧損，不隨帳戶/日期篩選變動）；
  // 筆記逐筆：R 值與右側金額都取該筆交易自己的 pnl。
  const { data: averageLossData } = useAverageLoss();
  const averageLoss = averageLossData?.averageLoss ?? null;
  return (
    <button type="button" className={styles.card} data-return-focus={item.trade.id} onClick={() => onOpen(item.trade)}>
      <div className={styles.cardTop}>
        <span className={`${styles.badge} ${item.side === 'Long' ? styles.badgeLong : styles.badgeShort} mono`}>
          <Icon name={item.side === 'Long' ? 'arrowUpRight' : 'arrowDownRight'} hint={t(item.side === 'Long' ? 'tradelog.filterLong' : 'tradelog.filterShort')} />
          <span className="sr-only">{t(item.side === 'Long' ? 'side.long' : 'side.short')}</span>
        </span>
        <span className={styles.cardSym}>{highlight(item.sym, keyword)}</span>
        <span className={`${styles.cardR} mono`} data-hint={t(PORTFOLIO ? 'journal.lotReturn' : 'tradelog.colR')}>
          {PORTFOLIO ? simpleReturn([item.trade]) : formatR(item.pnl, averageLoss)}
        </span>
        <span
          className={`${styles.cardPnl} mono`}
          style={{ color: pnlColor(item.pnl) }}
        >
          {journalMoney(item.pnl)}
        </span>
      </div>

      {account && <div className={styles.account}><AccountName entry={account} /></div>}
      {item.snippet && <div className={keyword ? styles.foundSnippet : styles.cardSnippet}>{highlight(item.snippet, keyword)}</div>}

      {(item.mistakes.length > 0 || item.tags.length > 0 || item.emotions.length > 0) && (
        <div className={styles.cardTags}>
          {item.emotions.map((emotion) => (
            <span key={`e-${emotion}`} className={`${styles.tag} ${styles.emotion}`}>
              {highlight(moodLabel(emotion), keyword)}
            </span>
          ))}
          {item.mistakes.map((m) => (
            <span key={`m-${m}`} className={`${styles.tag} ${styles.tagMistake}`}>
              {highlight(m, keyword)}
            </span>
          ))}
          {item.tags.map((tag) => (
            <TradeLabel key={`t-${tag}`} id={tag} className={styles.tag}>
              {highlight(strategyLabel(tag, t), keyword)}
            </TradeLabel>
          ))}
        </div>
      )}

      {item.screenshotCount > 0 && (
        <div className={styles.cardShots} role="img" aria-label={t('journal.screenshots', { count: item.screenshotCount })}>
          <Icon name="image" size={13} />
          {item.screenshotCount}
        </div>
      )}
    </button>
  );
}
