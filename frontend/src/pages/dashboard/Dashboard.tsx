import { PORTFOLIO } from '@/lib/apiConfig';
import { InvestmentDashboard } from './InvestmentDashboard';
import { StatMark } from '@/components/StatMark/StatMark';
import { ActionButton } from '@/components/Icon/ActionButton';
import { Icon } from '@/components/Icon/Icon';
import { loadIssue } from '@/lib/loadIssue';
import { useCallback, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useChartMount } from '@/features/kpi/useChartMount';
import { DrawdownDialog } from '@/features/kpi/DrawdownDialog';
import { useTranslation } from 'react-i18next';
import { PerformanceNotes } from '@/features/kpi/PerformanceNotes';
import { useTrades } from '@/features/trades/useTrades';
import { useTransactions } from '@/features/transactions/useTransactions';
import { useKpiCards } from '@/features/kpi/useKpiCards';
import { useUiStore } from '@/store/uiStore';
import { useAutoMonthOffset } from '@/features/trades/useAutoMonthOffset';
import { currentMonthIdx, currentYear, parseISODate, toISODate } from '@/lib/today';
import { useLocalDate } from '@/lib/useLocalDate';
import { unreadWeeklyAccounts } from '@/lib/dashboardPreferences';
import { weekRange } from '@/lib/weeklyReport';
import { toMetricsLang } from '@/i18n';
import { pnlTone } from '@/lib/outcomes';
import { fmtSummary, fmtMonthYear, fmtShortDate } from '@/lib/format';
import { computeFundingKpis } from '@/lib/funding';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { MobileMetrics } from './MobileMetrics';
import { SegmentedControl, type SegmentOption } from '@/components/SegmentedControl/SegmentedControl';
import { buildCalendar, computeKpis, tradesInRange, type EquityRange } from '@/lib/metrics';
import { CustomizePopover } from './CustomizePopover';
import { KpiCard, type KpiCardVM } from './KpiCard';
import { EquityCurveCard } from './EquityCurveCard';
import { TradeScoreCard } from './TradeScoreCard';
import { SolNotebook } from './SolNotebook';
import { TradingMonths } from './TradingMonths';
import { RecentTrades } from './RecentTrades';
import { PageLoadState } from '@/components/QueryState/QueryState';
import styles from './Dashboard.module.css';

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const RANGES = ['all', 'month', 'quarter', 'year'] as const;

export function Dashboard(props: { returning?: boolean }) {
  return PORTFOLIO ? <InvestmentDashboard /> : <TradingDashboard {...props} />;
}

function TradingDashboard({ returning = false }: { returning?: boolean }) {
  const { t, i18n } = useTranslation();
  const activeAccountIds = useUiStore((s) => s.activeAccountIds);
  const platforms = useUiStore((s) => s.platforms);
  const kpiVisible = useUiStore((s) => s.kpiVisible);
  const hidden = useUiStore((s) => s.overviewHidden);
  const showCents = useUiStore((s) => s.showCents);
  const asOf = useLocalDate();
  const setMonthOffset = useUiStore((s) => s.setMonthOffset);
  const setTab = useUiStore((s) => s.setTab);
  const openMonthOverview = useUiStore((s) => s.openMonthOverview);

  const openTradeModal = useUiStore((s) => s.openTradeModal);
  const metricsRef = useRef<HTMLDivElement>(null);
  const isMobile = useMediaQuery('(max-width: 640px)');
  // 頁級範圍：KPI 與權益曲線共用同一個 state，標示範圍＝計算範圍（誠信）。
  const range = useUiStore((s) => s.dashboardRange);
  const setDashboardRange = useUiStore((s) => s.setDashboardRange);
  // 從月報或月曆來的指定月份保留在原位，方便和預設期間來回比對。
  const [previousMonth, setPreviousMonth] = useState<EquityRange | null>(null);
  const comparison = range.startsWith('month:') ? range : previousMonth;
  const setRange = (next: EquityRange) => {
    if (range.startsWith('month:')) setPreviousMonth(range);
    setDashboardRange(next);
  };
  const setReviewPeriod = useUiStore((s) => s.setReviewPeriod);

  const tradesQuery = useTrades(activeAccountIds);
  const { data: tradesData } = tradesQuery;
  const issue = loadIssue({ [t('state.trades')]: tradesQuery });
  const chartsReady = useChartMount(!!issue, returning);
  const trades = useMemo(() => tradesData ?? [], [tradesData]);
  // 本月沒交易時，月曆預設跳到最近有資料的月份（只做一次，見 useAutoMonthOffset）。
  const monthOffset = useAutoMonthOffset(tradesData, range.startsWith('month:') ? range.slice(6) : undefined);
  // Net Cashflow KPI 比照其他 KPI 跟隨 Topbar 選取帳戶（見 features/transactions/useTransactions 註解）。
  const { data: transactions, isPaused: fundingPaused, isError: fundingError, refetch: retryFunding } = useTransactions(activeAccountIds);

  const activeAccounts = useMemo(
    () => platforms.flatMap((p) => p.accounts).filter((a) => activeAccountIds.includes(a.id)),
    [platforms, activeAccountIds],
  );
  // 期間指標依選取範圍過濾；Balance 與連勝連敗是「帳戶現況」不是期間指標，一律全歷史。
  const rangeTrades = useMemo(() => tradesInRange(trades, range, asOf), [trades, range, asOf]);
  const kpisAll = useMemo(() => computeKpis(trades, activeAccounts), [trades, activeAccounts]);
  const kpis = useMemo(() => range === 'all' ? kpisAll : computeKpis(rangeTrades, activeAccounts),
    [range, kpisAll, rangeTrades, activeAccounts]);
  const fundingKpis = useMemo(() => computeFundingKpis(transactions ?? []), [transactions]);
  const calendar = useMemo(() => buildCalendar(monthOffset, trades), [monthOffset, trades]);

  const allTradeKpis = useKpiCards(kpisAll);
  const [showDrawdown, setShowDrawdown] = useState(false);
  const openDrawdown = useCallback(() => setShowDrawdown(true), []);
  const periodCards = useKpiCards(kpis, openDrawdown);
  const fundingReady = transactions !== undefined && !fundingError && !fundingPaused;
  const netCashflowCard: KpiCardVM = {
    key: 'netCashflow', icon: 'cash', allTime: fundingReady,
    label: t('kpi.netCashflow'),
    value: fundingReady ? fmtSummary(fundingKpis.netCashflow, showCents) : '—',
    valueColor: fundingReady ? pnlTone(fundingKpis.netCashflow) : 'ink',
    note: fundingReady ? t('dashboard.rangeSubtitle.all') : t(fundingPaused ? 'state.offline' : fundingError ? 'dashboard.unavailable' : 'state.loading'),
    onClick: fundingError ? () => void retryFunding() : () => setTab('funding'),
    actionHint: t(fundingError ? 'state.retry' : 'kpi.netCashflowHint'),
  };
  const kpiCards = periodCards.map((card) => {
    if (card.key === 'balance' || card.key === 'streak') {
      const current = allTradeKpis.find((kpi) => kpi.key === card.key) ?? card;
      return { ...current, note: t('dashboard.current') };
    }
    return card;
  });
  const visibleKpis = [...kpiCards, netCashflowCard].filter((card) => kpiVisible[card.key as keyof typeof kpiVisible]);
  const kpiCols = visibleKpis.length <= 6 ? Math.max(1, visibleKpis.length) : Math.ceil(visibleKpis.length / 2);

  // 週報提示：上週有交易且尚未在 Reports 看過上週回顧 → 顯示提示。
  const lastWeek = useMemo(() => weekRange(-1, asOf), [asOf]);
  const weeklyRead = useUiStore((s) => s.weeklyRead);
  const markWeeklyRead = useUiStore((s) => s.markWeeklyRead);
  const unread = useMemo(() => unreadWeeklyAccounts(trades, lastWeek, weeklyRead), [trades, lastWeek, weeklyRead]);
  const dismissWeeklyHint = () => markWeeklyRead(lastWeek.from, unread);
  const viewLastWeek = () => {
    setReviewPeriod(null, false);
    setTab('reports');
  };

  const lang = toMetricsLang(i18n.language);
  const isZh = lang === 'zh';
  const monthLabel = (year: number, month: number) => isZh ? `${year} 年 ${month + 1} 月` : `${MONTHS_EN[month]} ${year}`;
  const quarter = Math.floor(currentMonthIdx() / 3) + 1;
  const labels = {
    all: '',
    month: monthLabel(currentYear(), currentMonthIdx()),
    quarter: isZh ? `${currentYear()} 年 Q${quarter}` : `Q${quarter} ${currentYear()}`,
    year: String(currentYear()),
  };
  const options: SegmentOption<EquityRange>[] = RANGES.map((key) => ({
    key, label: t(`range.${key}`),
    ...(key === 'all' ? { icon: 'infinity' as const } : { mark: key[0].toUpperCase() }),
  }));
  let subtitle: string;
  if (range === 'all' || range === 'month' || range === 'quarter' || range === 'year') {
    subtitle = t(`dashboard.rangeSubtitle.${range}`, { label: labels[range] });
  } else {
    const [year, month] = range.slice(6).split('-').map(Number);
    subtitle = fmtMonthYear(year, month - 1, lang);
  }
  if (comparison) {
    const [year, month] = comparison.slice(6).split('-').map(Number);
    options.push({ key: comparison, label: monthLabel(year, month - 1), mark: comparison.slice(6).replace('-', '/') });
  }
  const latestMonth = useMemo(() => {
    const latest = trades.reduce((day, tr) => tr.date <= asOf && tr.date > day ? tr.date : day, '');
    return latest ? parseISODate(latest) : null;
  }, [trades, asOf]);
  const jump = (date: Date) => {
    const offset = (date.getFullYear() - currentYear()) * 12 + date.getMonth() - currentMonthIdx();
    setRange(offset === 0 ? 'month' : `month:${toISODate(date).slice(0, 7)}`);
    setMonthOffset(offset);
    metricsRef.current?.focus();
  };

  const review = useCallback(() => {
    openMonthOverview(calendar.summary.month);
    metricsRef.current?.focus();
  }, [openMonthOverview, calendar.summary.month]);

  if (issue) return <PageLoadState issue={issue} />;

  return (
    <div className={styles.page}>
      <SolNotebook calendar={calendar} trades={trades} today={asOf} monthOffset={monthOffset} onReview={review} />
      {!hidden && <>
        <div className={styles.header}>
          <div>
            <h1 className={styles.title}>{t('dashboard.title')}</h1>
            <div className={styles.subtitle} aria-live="polite">
              {range === 'all' ? <StatMark icon="infinity" label={subtitle} /> : subtitle}
              <StatMark icon="trades" label={t('kpi.subTrades', { count: kpis.tradesCount })}>{kpis.tradesCount}</StatMark>
            </div>
          </div>
          <div className={styles.rangePicker} role="group" aria-label={t('dashboard.period')}>
            <SegmentedControl<EquityRange> size="sm" value={range} onChange={setRange} options={options} />
          </div>
          <CustomizePopover legacy={!!kpis.legacyPnlCount} mobile={isMobile} />
        </div>

        {unread.length > 0 && (
          <div className={styles.weeklyHint}>
            <button type="button" className={styles.weeklyLink} onClick={viewLastWeek}
              aria-label={t('dashboard.weeklyHintView')} aria-description={t('dashboard.weeklyHint')}>
              <Icon name="chart" size={19} />
              <span className="sr-only">{t('reports.weekly')}</span>
              <span className="mono">{fmtShortDate(lastWeek.from, lang)} – {fmtShortDate(lastWeek.to, lang)}</span>
              <Icon name="arrowRight" size={18} />
            </button>
            <ActionButton label={t('dashboard.weeklyHintDismiss')} icon="close" onClick={dismissWeeklyHint} />
          </div>
        )}

        <div ref={metricsRef} tabIndex={-1} className={styles.metrics} role="group" aria-label={t('dashboard.metrics')}>
          {!visibleKpis.length ? (
            <span className={styles.subtitle}>{t('dashboard.allHidden')}</span>
          ) : isMobile ? (
            <MobileMetrics cards={visibleKpis} />
          ) : (
            <div className={styles.kpiRow} style={{ '--kpi-cols': kpiCols } as CSSProperties}>
              {visibleKpis.map((vm, i) => (
                <KpiCard key={vm.key} vm={vm} rowStart={i % kpiCols === 0} />
              ))}
            </div>
          )}
        </div>

        {rangeTrades.length || latestMonth ? (
          <>
            <div className={styles.periodNotes}>
              {rangeTrades.length ? (
                <PerformanceNotes breakEvenCount={kpis.breakEvenCount} legacyCount={kpis.legacyPnlCount} estimated={kpis.orderEstimated} />
              ) : latestMonth && (
                <>
                  <span role="status">{t('dashboard.noPeriodTrades')}</span>
                  <button type="button" className={styles.latest} onClick={() => jump(latestMonth)}
                    aria-label={t('dashboard.jumpMonth', { label: fmtMonthYear(latestMonth.getFullYear(), latestMonth.getMonth(), lang) })}>
                    <Icon name="calendar" size={17} />{toISODate(latestMonth).slice(0, 7).replace('-', '/')}
                    <Icon name="arrowRight" size={17} />
                  </button>
                </>
              )}
            </div>
            <div className={styles.chartsRow} aria-busy={!chartsReady || undefined}>
              {chartsReady ? <>
                {rangeTrades.length || !latestMonth ? <EquityCurveCard kpis={kpis} /> :
                  <TradingMonths trades={trades} latest={latestMonth} jump={jump} />}
                <TradeScoreCard kpis={kpis} />
              </> : <div aria-hidden="true" />}
            </div>
          </>
        ) : (
          <section className={styles.emptyPeriod} aria-label={t('dashboard.equityCurve')}>
            <h2>{t('dashboard.noPeriodTrades')}</h2>
            {trades.length ? (
              <ActionButton icon="infinity" tone="primary" label={t('dashboard.viewAll')} onClick={() => setRange('all')} />
            ) : activeAccounts.length ? (
              <ActionButton icon="plus" tone="primary" label={t('tradelog.addTrade')} onClick={() => openTradeModal()} />
            ) : (
              <ActionButton icon="personAdd" tone="primary" label={t('settings.newAccount')} onClick={() => setTab('settings')} />
            )}
          </section>
        )}

        {chartsReady && <RecentTrades trades={trades} />}
        {showDrawdown && kpis.drawdown && (
          <DrawdownDialog details={kpis.drawdown} worstDay={kpis.worstDay} estimated={kpis.orderEstimated}
            onClose={() => setShowDrawdown(false)} />
        )}
      </>}
    </div>
  );
}
