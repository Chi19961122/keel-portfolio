import { PORTFOLIO } from '@/lib/apiConfig';
import { strategyLabel, tradeGroup, tradeGroups } from '@/lib/strategy';
import { OutcomeSwitch, type ResultFilter } from './OutcomeSwitch';
import { SolAmount } from '@/components/SolDial/SolAmount';
import { AppliedFilters, type AppliedFilter } from '@/components/AppliedFilters/AppliedFilters';
import { FilterSelect } from '@/components/FilterSelect/FilterSelect';
import { SearchField } from '@/components/SearchField/SearchField';
import { ActionButton } from '@/components/Icon/ActionButton';
import { Pager } from '@/components/Pager/Pager';
import { PageHeading } from '@/components/PageHeading/PageHeading';
import { useSavedRecord } from '@/components/SavedRecord/useSavedRecord';
import { useListState } from '@/app/ListScope';
import { loadIssue } from '@/lib/loadIssue';
import { pnlColor, summarizeOutcomes } from '@/lib/outcomes';
import { useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { PerformanceNotes } from '@/features/kpi/PerformanceNotes';
import { SegmentedControl } from '@/components/SegmentedControl/SegmentedControl';
import { StatMark } from '@/components/StatMark/StatMark';
import { Icon, type IconName } from '@/components/Icon/Icon';
import { DateRangePicker, QuickRangePills } from '@/components/DateRangePicker/DateRangePicker';
import { useTrades } from '@/features/trades/useTrades';
import { TradeActions } from '@/features/trades/TradeActions';
import { useTradeFiles } from './useTradeFiles';
import { TradeCards, TradeTag } from './TradeCards';
import { useAverageLoss } from '@/features/trades/useAverageLoss';
import { formatR } from '@/lib/tradeForm';
import { useAccountDirectory } from '@/features/settings/useAccountLabels';
import { AccountName } from '@/features/settings/AccountName';
import { useUiStore } from '@/store/uiStore';
import { fmtFullDate, fmtMoneyExact, fmtPct, fmtShortDate } from '@/lib/format';
import { isLegacyPnl } from '@/lib/metrics';
import { buildTagFilterOptions } from '@/lib/tagFilter';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { Dropdown } from '@/components/Dropdown/Dropdown';
import { useLocalDate } from '@/lib/useLocalDate';
import { EMPTY_RANGE, isoInRange, resolveDateRange, type DateSelection } from '@/lib/dateRange';
import { searchTrades, type TradeSortKey } from '@/lib/tradeSort';
import { etfName, etfSummary, twd } from '@/lib/etf';
import { PurchaseRows } from './PurchaseRows';
import { purchaseLabels, sortRecords, type ListKey, type ListSort } from './purchaseSort';
import { toMetricsLang } from '@/i18n';
import type { Instrument, Trade } from '@/types/trade';
import { PageLoadState } from '@/components/QueryState/QueryState';
import styles from './TradeLog.module.css';
import { useInstruments } from '@/features/instruments/useInstruments';
import { fmtPriceBySymbol } from '@/lib/priceFormat';

type SideFilter = 'all' | 'long' | 'short';
const PAGE_SIZES = [10, 20, 50];

const emptyFilters = {
  result: 'all' as ResultFilter, sideFilter: 'all' as SideFilter, tagFilter: '', search: '', symbol: '', dateRange: EMPTY_RANGE,
};
const initialList = {
  ...emptyFilters, dateRange: EMPTY_RANGE as DateSelection, expanded: false, sort: null as ListSort | null, page: 0, pageSize: 20,
};

function matchesResult(pnl: number, result: ResultFilter) {
  return result === 'all' || (pnl > 0 ? 'win' : pnl < 0 ? 'loss' : 'flat') === result;
}

function filterTrades(trades: Trade[], { result, sideFilter, tagFilter, dateRange, search, symbol, label }: typeof emptyFilters & { label?: (key: string) => string }) {
  const base = trades.filter((tr) => {
    if (!matchesResult(tr.pnl, result)) return false;
    if (sideFilter === 'long' && tr.side !== 'Long') return false;
    if (sideFilter === 'short' && tr.side !== 'Short') return false;
    if (tagFilter && !tr.tags.includes(tagFilter)) return false;
    return isoInRange(tr.date, dateRange);
  });
  if (PORTFOLIO && search.trim()) {
    const keyword = search.trim().toLowerCase();
    const matched = new Set(searchTrades(base, search, symbol, label));
    return base.filter(tr => matched.has(tr) || ((!symbol || tr.sym === symbol)
      && (etfName(tr.sym, 'zh').includes(keyword) || etfName(tr.sym, 'en').toLowerCase().includes(keyword))));
  }
  return searchTrades(base, search, symbol, label);
}

interface Props {
  saved: Trade | null;
  dismissSaved: () => void;
}

export function TradeLog(props: Props) {
  return PORTFOLIO ? <TradeList {...props} /> : <ImportableTradeList {...props} />;
}

// 公開版不掛載匯入功能，包含檔案欄位與文件層級的貼上事件。
function ImportableTradeList(props: Props) {
  const files = useTradeFiles({ direct: true });
  const { data: instruments } = useInstruments();
  const { data: losses } = useAverageLoss();
  return <TradeList {...props} files={files} instruments={instruments} averageLoss={losses?.averageLoss} />;
}

function TradeList({ saved, dismissSaved, files, instruments = [], averageLoss = null }: Props & {
  files?: ReturnType<typeof useTradeFiles>;
  instruments?: Instrument[];
  averageLoss?: number | null;
}) {
  const { t, i18n } = useTranslation();
  const isZh = toMetricsLang(i18n.language) === 'zh';
  const activeAccountIds = useUiStore((s) => s.activeAccountIds);
  const { names, labels: accounts } = useAccountDirectory();
  const useCards = useMediaQuery('(max-width: 1060px)');
  const isMobile = useMediaQuery('(max-width: 640px)');
  const openTradeModal = useUiStore((s) => s.openTradeModal);
  const tradesQuery = useTrades(activeAccountIds);
  const { data: trades = [] } = tradesQuery;
  const issue = loadIssue({ [t('state.trades')]: tradesQuery });

  const [list, update, replaceList] = useListState(initialList);
  const { result, expanded, sideFilter, tagFilter, search, symbol, sort, dateRange: selection, page, pageSize } = list;
  const asOf = useLocalDate();
  const dateRange = useMemo(() => resolveDateRange(selection, asOf), [selection, asOf]);
  const symbols = useMemo(() => {
    const codes = new Set(trades.map((trade) => trade.sym.trim().toUpperCase()).filter(Boolean));
    // 切換帳戶後即使零筆，仍顯示生效的篩選與清除入口。
    if (symbol) codes.add(symbol);
    return [...codes].sort();
  }, [trades, symbol]);
  const results = useRef<HTMLDivElement>(null);
  const moveToResults = useRef(false);
  const tagTrigger = useRef<HTMLButtonElement | null>(null);
  const filterToggle = useRef<HTMLButtonElement>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const query = useMemo(() => ({ sideFilter, tagFilter, dateRange, search, symbol, label: (id: string) => strategyLabel(id, t) }),
    [sideFilter, tagFilter, dateRange, search, symbol, t]);
  const candidates = useMemo(() => filterTrades(trades, { ...query, result: 'all' }), [trades, query]);
  const totals = useMemo(() => summarizeOutcomes(candidates), [candidates]);
  const filtered = useMemo(() => sortRecords(
    result === 'all' ? candidates : candidates.filter(trade => matchesResult(trade.pnl, result)),
    sort, averageLoss,
  ), [candidates, result, sort, averageLoss]);

  // 全部符合篩選的交易。小計不依賴平倉順序，搜尋時可省下排序和回撤計算。
  const summary = useMemo(() => ({
    ...(result === 'all' ? totals : summarizeOutcomes(filtered)),
    legacyPnlCount: filtered.filter(isLegacyPnl).length,
  }), [filtered, totals, result]);

  const investment = useMemo(() => PORTFOLIO ? etfSummary(filtered) : null, [filtered]);

  // 桌面列出常用標籤和「更多」，手機可橫向捲動全部選項。
  const tagOptions = useMemo(() => buildTagFilterOptions(trades, undefined, tagFilter), [trades, tagFilter]);
  const moreSelected = tagOptions.overflow.includes(tagFilter);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const clampedPage = Math.min(page, pageCount - 1);
  const savedPage = saved ? Math.floor(filtered.findIndex((tr) => tr.id === saved.id) / pageSize) : -1;
  const otherPage = useMemo(() => {
    if (savedPage < 0 || savedPage === clampedPage) return undefined;
    return { number: savedPage + 1, filters: { ...list, page: savedPage } };
  }, [savedPage, clampedPage, list]);
  const cleared = { ...initialList, expanded, sort, pageSize };
  const accountLabelFor = (accountId: string) => accounts.get(accountId) ?? '—';
  const dateLang = isZh ? 'zh' : 'en';
  const receipt = useSavedRecord({
    saved, dismissSaved, title: t('tradelog.saved'),
    detail: saved ? [accountLabelFor(saved.accountId), fmtFullDate(saved.date, dateLang), saved.sym, fmtMoneyExact(saved.pnl)].join(' · ') : '',
    filters: list, cleared, change: replaceList, rows: filtered, ready: !issue && !tradesQuery.isFetching,
    excluded: !!saved && !filterTrades([saved], { ...query, result }).length, otherPage, controls: searchRef,
  });
  const start = clampedPage * pageSize;
  const paged = filtered.slice(start, start + pageSize);
  const rangeLabel = `${t('tradelog.showing')} ${filtered.length ? start + 1 : 0}–${start + paged.length} ${t('tradelog.of')} ${filtered.length}`;
  const changePage = (target: number) => {
    moveToResults.current = true;
    update({ page: target });
  };
  const toggleTag = (tag: string) => update({ tagFilter: tagFilter === tag ? '' : tag, page: 0 });
  const pickTag = (tag: string, button: HTMLButtonElement) => {
    tagTrigger.current = button;
    toggleTag(tag);
  };
  useLayoutEffect(() => {
    const trigger = tagTrigger.current;
    tagTrigger.current = null;
    // 保留原位重按取消的能力。換頁造成原標籤卸載時，焦點跟著新的結果走。
    if (trigger?.isConnected) {
      trigger.focus({ preventScroll: true });
      trigger.scrollIntoView({ block: 'nearest' });
      return;
    }
    if ((!moveToResults.current && !trigger) || !results.current) return;
    moveToResults.current = false;
    results.current.focus({ preventScroll: true });
    results.current.scrollIntoView({ block: 'start' });
  }, [page, pageSize, tagFilter]);

  /** 點欄位標題切換排序。 */
  const toggleSort = (key: ListKey) => {
    update({ sort: { key, dir: sort?.key === key && sort.dir === 'asc' ? 'desc' : 'asc' }, page: 0 });
  };

  /** 排序指示符（▲/▼）。 */
  const sortMark = (key: TradeSortKey) => (sort?.key === key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : '');

  const hasFilters = !!(result !== 'all' || symbol || tagFilter || dateRange.from || dateRange.to || search || sideFilter !== 'all');
  const clearFilters = () => {
    replaceList(cleared);
    searchRef.current?.focus();
  };
  const openAdd = () => openTradeModal(null);
  const openEdit = (trade: Trade) => openTradeModal(trade);

  const applyDateRange = (range: DateSelection) => update({ dateRange: range, page: 0 });

  const sortLabels: Partial<Record<ListKey, string>> = PORTFOLIO ? purchaseLabels(isZh) : {
    date: t('tradelog.colDate'), sym: t('tradelog.colSymbol'), entry: t('tradelog.colEntry'),
    exit: t('tradelog.colExit'), qty: t('tradelog.colQty'), pnl: t('tradelog.colPnl'), r: t('tradelog.colR'),
  };
  const applied: AppliedFilter[] = [];
  if (sideFilter !== 'all') applied.push({
    field: t('tradelog.colSide'), value: t(sideFilter === 'long' ? 'side.long' : 'side.short'),
    icon: sideFilter === 'long' ? 'arrowUpRight' : 'arrowDownRight',
    clear: () => update({ sideFilter: 'all', page: 0 }),
  });
  if (tagFilter) {
    const { title, icon } = tradeGroups[tradeGroup(tagFilter)];
    applied.push({
      field: t(title), value: strategyLabel(tagFilter, t), icon,
      clear: () => update({ tagFilter: '', page: 0 }),
    });
  }
  if (dateRange.from || dateRange.to) applied.push({
    field: t('calendar.dateRange'), icon: 'calendar',
    value: dateRange.from === dateRange.to ? dateRange.from : [dateRange.from || '…', dateRange.to || '…'].join(' – '),
    clear: () => applyDateRange(EMPTY_RANGE),
  });
  if (sort) applied.push({
    field: t('tradelog.sortBy'), value: sortLabels[sort.key] + (sort.dir === 'asc' ? ' ↑' : ' ↓'), icon: 'transfer',
    clear: () => update({ sort: null, page: 0 }),
  });
  const outcomeControl = (trades.length > 0 || result !== 'all') && (
    <OutcomeSwitch stats={totals} value={result} change={value => update({ result: value, page: 0 })} />
  );
  const tradeCountLabel = t('tradelog.countTrades', { count: summary.tradesCount });
  const net = summary.tradesCount ? (investment ? twd(investment.pnl, 2) : fmtMoneyExact(summary.netPnl)) : '—';
  const reset = hasFilters && <ActionButton label={t('tradelog.resetFilters')} icon="reset" onClick={clearFilters} />;
  const contexts = (['market', 'source'] as const).map(key => tagOptions[key].length > 0 && (
    <div className={styles.tagGroup} key={key} role="group" aria-label={t(tradeGroups[key].title)}>
      {tagOptions[key].map(tag => (
        <button type="button" key={tag} aria-pressed={tagFilter === tag}
          data-hint={t(tradeGroups[key].title)} className={styles.tagPill} onClick={() => toggleTag(tag)}>
          <Icon name={tradeGroups[key].icon} size={15} />
          {strategyLabel(tag, t)}
        </button>
      ))}
    </div>
  ));
  const imports = files && <div className={styles.imports}>{files.buttons}</div>;
  const keywordHint = PORTFOLIO
    ? (isZh ? '可搜尋 ETF 代碼、名稱或投入方式。' : 'Search by ETF code, name or investment plan.')
    : t('tradelog.keywordHint');
  const searchTools = (
    <div className={styles.searchTools}>
      <FilterSelect icon="candle" label={PORTFOLIO ? (isZh ? '篩選 ETF' : 'Filter by ETF') : t('tradelog.exactSymbol')}
        all={PORTFOLIO ? (isZh ? '全部 ETF' : 'All ETFs') : t('tradelog.allSymbols')}
        value={symbol} options={symbols.map(code => ({ value: code, label: PORTFOLIO ? code + ' · ' + etfName(code, dateLang) : code }))}
        onChange={(value) => update({ symbol: value, page: 0 })} />
      <SearchField inputRef={searchRef} label={PORTFOLIO ? (isZh ? '搜尋買進紀錄' : 'Search purchases') : t('tradelog.search')}
        placeholder={PORTFOLIO ? (isZh ? '代碼、名稱或投入方式' : 'ETF or plan') : undefined} description={keywordHint}
        maxLength={null} value={search} onChange={(value) => update({ search: value, page: 0 })} />
      {isMobile ? imports : <span className={styles.reset}>{reset}</span>}
    </div>
  );

  if (issue) return <>{receipt.notice}<PageLoadState issue={issue} />{files?.dialog}</>;

  return (
    <div className={styles.page}>
      <PageHeading className={styles.heading} title={t('nav.tradelog')} scene="tradelog" detail={
        <span className={styles.tradeCount}>
          {summary.tradesCount ? (
            <StatMark icon="trades" label={tradeCountLabel}>{summary.tradesCount}</StatMark>
          ) : tradeCountLabel}
        </span>
      }>
        {!useCards && outcomeControl}
        <div className={`${styles.summary} ${PORTFOLIO ? styles.etfSummary : ''}`} aria-live="polite">
          <span className={styles.summaryItem}>
            <span>{investment ? (isZh ? '未實現損益' : 'Unrealized') : t(summary.legacyPnlCount ? 'kpi.recorded' : 'kpi.net')}</span>
            <strong style={{ '--length': net.length, color: investment ? pnlColor(investment.pnl) : undefined } as CSSProperties}>
              <SolAmount text={net} />
            </strong>
          </span>
          <span className={styles.summaryItem}>
            {investment ? <>
              <span>{isZh ? '報酬率' : 'Return'}</span>
              <strong>{investment.returnPct == null ? '—' : fmtPct(investment.returnPct, 2)}</strong>
            </> : <>
              <StatMark icon="trophy" label={t('kpi.winrate')} />
              <strong>{summary.tradesCount ? fmtPct(summary.winRate) : '—'}</strong>
            </>}
          </span>
        </div>
        {!isMobile && imports}
        {isMobile ? (
          <ActionButton ref={filterToggle} icon="sliders" label={t('tradelog.filters')} count={applied.length} tone="soft"
            aria-expanded={expanded} aria-controls="trade-filters" onClick={() => update({ expanded: !expanded })} />
        ) : (
          <ActionButton icon={PORTFOLIO ? 'calculate' : 'plus'} label={t(PORTFOLIO ? 'portfolio.preview' : 'tradelog.addTrade')} size="lg" tone="primary" onClick={openAdd} />
        )}
      </PageHeading>

      {useCards && outcomeControl}
      {receipt.notice}
      {files?.dialog}
      {files?.csvNotice && <div className={styles.notice} role="status">{files.csvNotice}</div>}
      {files?.csvError && <div className={styles.error} role="alert">{files.csvError}</div>}

      <div id="trade-filters" className={`${styles.filterPanel} ${PORTFOLIO ? styles.etfFilters : ''}`} hidden={isMobile && !expanded}>
        <div className={styles.filters}>
          {!PORTFOLIO && <SegmentedControl
            size="sm"
            label={t('tradelog.colSide')}
            value={sideFilter}
            onChange={(v) => update({ sideFilter: sideFilter === v ? 'all' : v, page: 0 })}
            options={[
              { key: 'all', label: t('tradelog.filterAll'), icon: 'trades' },
              { key: 'long', label: t('tradelog.filterLong'), icon: 'arrowUpRight' },
              { key: 'short', label: t('tradelog.filterShort'), icon: 'arrowDownRight' },
            ]}
          />}
          <div className={styles.tagPills}>
            {isMobile && contexts}
            <div className={`${styles.tagGroup} ${styles.strategyGroup}`} role="group" aria-label={t('tradelog.colTags')}>
              <button type="button" aria-label={PORTFOLIO ? (isZh ? '全部投入方式' : 'All plans') : t('tradelog.allTags')} aria-pressed={!tagFilter}
                className={styles.tagPill} onClick={() => toggleTag('')}>
                <Icon name="tags" />
              </button>
              {(isMobile ? tagOptions.visible.concat(tagOptions.overflow) : tagOptions.visible).map(tag => (
                <button type="button" key={tag} aria-pressed={tagFilter === tag}
                  className={styles.tagPill} onClick={() => toggleTag(tag)}>
                  {strategyLabel(tag, t)}
                </button>
              ))}
              {!isMobile && tagOptions.overflow.length > 0 && (
                <Dropdown compact label={PORTFOLIO ? (isZh ? '更多投入方式' : 'More plans') : t('tradelog.moreTagsLabel')} placeholder={t('tradelog.moreTags')}
                  options={tagOptions.overflow.map(value => ({ value, label: strategyLabel(value, t) }))}
                  value={moreSelected ? tagFilter : ''} onChange={toggleTag} />
              )}
            </div>
            {!isMobile && contexts}
          </div>
        </div>

        <div className={styles.dateRow}>
          <QuickRangePills value={selection} onApply={applyDateRange} />
          <DateRangePicker value={dateRange} onApply={applyDateRange} onClear={() => applyDateRange(EMPTY_RANGE)}
            triggerIcon="calendar" />
          {!isMobile && searchTools}
        </div>

        {useCards && (
          <div className={styles.cardSort}>
            <span>{t('tradelog.sortBy')}</span>
            <Dropdown label={t('tradelog.sortBy')}
              value={sort ? sort.key + '-' + sort.dir : ''}
              onChange={(next) => {
                const [key, dir] = next.split('-');
                update({ sort: key ? { key: key as ListKey, dir: dir === 'asc' ? 'asc' : 'desc' } : null, page: 0 });
              }}
              options={[
                { value: '', label: t('tradelog.originalSort') },
                ...(Object.keys(sortLabels) as ListKey[]).flatMap(key => [
                  { value: key + '-asc', label: sortLabels[key] + ' ↑ · ' + t('tradelog.ascending') },
                  { value: key + '-desc', label: sortLabels[key] + ' ↓ · ' + t('tradelog.descending') },
                ]),
              ]}
            />
          </div>
        )}
      </div>
      {isMobile && searchTools}
      {isMobile && !expanded && (
        <AppliedFilters filters={applied} label={t('tradelog.filters')} trigger={filterToggle} />
      )}
      <div className={styles.statusRow}>
        {investment
          ? <span className={styles.keywordHint}>
            {isZh ? '含手續費成本' : 'Cost incl. fees'} {twd(investment.cost, 2)} · {isZh ? '參考市值' : 'Illustrative value'} {twd(investment.value, 2)}
          </span>
          : <PerformanceNotes breakEvenCount={summary.breakEvenCount} legacyCount={summary.legacyPnlCount} />}
        {search.trim() && !symbol && !investment && <div className={styles.keywordHint}>{keywordHint}</div>}
        {isMobile && <span className={styles.reset}>{reset}</span>}
      </div>

      <div
        className={useCards ? styles.cardResults : styles.tableCard}
        ref={results}
        role="region"
        aria-label={rangeLabel}
        tabIndex={-1}
      >
        {PORTFOLIO ? (
          <PurchaseRows trades={paged} names={names} cards={useCards} sort={sort} onSort={toggleSort}
            activeTag={tagFilter} onPickTag={pickTag} />
        ) : useCards ? (
          <TradeCards location={receipt} key={start} trades={paged} averageLoss={averageLoss} names={names}
            activeTag={tagFilter} onPickTag={pickTag} />
        ) : (
          <table className={styles.table}>
            <colgroup>
              <col className={styles.dateCol} />
              {activeAccountIds.length > 1 && <col className={styles.accountCol} />}
              <col className={styles.symbolCol} />
              <col className={styles.sideCol} />
              <col className={styles.priceCol} span={2} />
              <col className={styles.qtyCol} />
              <col className={styles.moneyCol} />
              <col className={styles.rCol} />
              <col />
              <col className={styles.actionsCol} />
            </colgroup>
            <thead>
              <tr>
                <SortableTh icon="calendar" label={t('tradelog.colDate')} sorted={sortMark('date')} onClick={() => toggleSort('date')} />
                {activeAccountIds.length > 1 && <th scope="col" aria-label={t('tradelog.colAccount')}><Icon name="wallet" /></th>}
                <SortableTh icon="candle" label={t('tradelog.colSymbol')} sorted={sortMark('sym')} onClick={() => toggleSort('sym')} />
                <th scope="col" aria-label={t('tradelog.colSide')}><Icon name="transfer" /></th>
                <SortableTh icon="enter" label={t('tradelog.colEntry')} sorted={sortMark('entry')} onClick={() => toggleSort('entry')} num />
                <SortableTh icon="exit" label={t('tradelog.colExit')} sorted={sortMark('exit')} onClick={() => toggleSort('exit')} num />
                <SortableTh icon="quantity" label={t('tradelog.colQty')} sorted={sortMark('qty')} onClick={() => toggleSort('qty')} num />
                <SortableTh icon="plusMinus" label={t('tradelog.colPnl')} sorted={sortMark('pnl')} onClick={() => toggleSort('pnl')} num />
                <SortableTh mark="R" label={t('tradelog.colR')} sorted={sortMark('r')} onClick={() => toggleSort('r')} num />
                <th scope="col" aria-label={t('tradelog.colTags')}><Icon name="tags" /></th>
                <th scope="col" className={styles.num}><span className="sr-only">{t('common.actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {paged.map((tr) => (
                <tr key={tr.id} data-located={receipt.id === tr.id || undefined} className={styles.row} onClick={() => openEdit(tr)}>
                  <td className={styles.tradeDate}><time dateTime={tr.date}>{fmtShortDate(tr.date, dateLang)}</time></td>
                  {activeAccountIds.length > 1 && <td className={styles.account}><AccountName entry={names.get(tr.accountId)} /></td>}
                  <td className={styles.sym}>{tr.sym}</td>
                  <td>
                    <span
                      className={styles.badge}
                      style={{
                        background: tr.side === 'Long' ? 'var(--long-badge-bg)' : 'var(--short-badge-bg)',
                        color: tr.side === 'Long' ? 'var(--long-badge-ink)' : 'var(--short-badge-ink)',
                      }}
                    >
                      <Icon name={tr.side === 'Long' ? 'arrowUpRight' : 'arrowDownRight'} hint={t(tr.side === 'Long' ? 'tradelog.filterLong' : 'tradelog.filterShort')} />
                      <span className="sr-only">{t(tr.side === 'Long' ? 'side.long' : 'side.short')}</span>
                    </span>
                  </td>
                  <td className={styles.mono}>{fmtPriceBySymbol(tr.entry, tr.sym, instruments)}</td>
                  <td className={styles.mono}>{fmtPriceBySymbol(tr.exit, tr.sym, instruments)}</td>
                  <td className={styles.mono}>{tr.qty}</td>
                  <td className={`${styles.mono} ${styles.booked}`} style={{ color: pnlColor(tr.pnl) }}>
                    {fmtMoneyExact(tr.pnl)}
                  </td>
                  <td className={styles.mono}>{formatR(tr.pnl, averageLoss)}</td>
                  <td>
                    <div className={styles.tags}>
                      {tr.tags.map((tag) => (
                        <TradeTag key={tag} tag={tag} activeTag={tagFilter} onPickTag={pickTag} />
                      ))}
                    </div>
                  </td>
                  <td><TradeActions location={receipt} trade={tr} account={accountLabelFor(tr.accountId)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {filtered.length === 0 && (
          <div className={styles.empty}>{PORTFOLIO
            ? (isZh ? '沒有符合條件的買進紀錄。' : 'No purchases match your filters.')
            : t(trades.length ? 'tradelog.empty' : 'tradelog.noTrades')}</div>
        )}
      </div>

      {filtered.length > PAGE_SIZES[0] && (
        <div className={styles.pagination}>
          {pageCount === 1 && (
            <div className={styles.showing}>
              <StatMark icon="list" label={rangeLabel}>{start + 1}–{start + paged.length} / {filtered.length}</StatMark>
            </div>
          )}
          <div className={styles.perPage}>
            <SegmentedControl
              size="sm"
              label={PORTFOLIO ? (isZh ? '每頁筆數' : 'Purchases per page') : t('tradelog.pageSize')}
              value={String(pageSize)}
              onChange={(v) => {
                if (pageSize === Number(v)) return;
                update({ pageSize: Number(v) });
                changePage(0);
              }}
              options={PAGE_SIZES.map((n) => ({ key: String(n), label: String(n) }))}
            />
          </div>
          {pageCount > 1 && (
            <div className={styles.pager}>
              <Pager page={clampedPage} last={pageCount - 1} start={start} end={start + paged.length}
                total={filtered.length} onPage={changePage} />
            </div>
          )}
        </div>
      )}

    </div>
  );
}

/** 可點擊排序的表頭欄（含 aria-sort）。 */
function SortableTh({
  label,
  icon,
  mark,
  sorted,
  onClick,
  num,
}: {
  label: string;
  icon?: IconName;
  mark?: string;
  /** 排序指示符（空字串代表未排序）。 */
  sorted: string;
  onClick: () => void;
  num?: boolean;
}) {
  return (
    <th
      scope="col"
      className={`${num ? styles.num : ''} ${styles.sortable}`}
      aria-sort={sorted === ' ▲' ? 'ascending' : sorted === ' ▼' ? 'descending' : 'none'}
    >
      <button type="button" aria-label={label} onClick={onClick}>
        {icon ? <Icon name={icon} /> : mark ?? label}<span aria-hidden="true">{sorted}</span>
      </button>
    </th>
  );
}
