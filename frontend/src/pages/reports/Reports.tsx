import { strategyLabel, tradeGroup, tradeGroups } from '@/lib/strategy';
import { useAccountLabels } from '@/features/settings/useAccountLabels';
import { PageHeading } from '@/components/PageHeading/PageHeading';
import { Icon, type IconName } from '@/components/Icon/Icon';
import { BarBlock, type BarDatum } from './BarBlock';
import { loadIssue } from '@/lib/loadIssue';
import { pnlColor } from '@/lib/outcomes';
import { useCallback, useMemo, useState } from 'react';
import { DrawdownDialog } from '@/features/kpi/DrawdownDialog';
import { CentsSwitch } from '@/features/kpi/MetricSwitch';
import { useTranslation } from 'react-i18next';
import { PerformanceNotes } from '@/features/kpi/PerformanceNotes';
import { useTrades } from '@/features/trades/useTrades';
import { TradeBreakdowns } from './TradeBreakdowns';
import { AccountScope } from '@/components/AccountScope/AccountScope';
import { useKpiCards } from '@/features/kpi/useKpiCards';
import { useUiStore } from '@/store/uiStore';
import { computeKpis } from '@/lib/metrics';
import { weekOffsetForDate, weekRange } from '@/lib/weeklyReport';
import type { Trade } from '@/types/trade';
import { useLocalDate } from '@/lib/useLocalDate';
import {
  type TimeSample,
  buildHoldingDistribution,
  buildHourlyStats,
  buildMonthlyPerformance,
  buildStrategyStats,
  buildWeekdayWinRate,
} from '@/lib/reports';
import { WeeklyReview } from './WeeklyReview';
import { fmtMoney, fmtMoneyExact, fmtMonthYear, fmtShortDate, fmtSummary } from '@/lib/format';
import { toMetricsLang } from '@/i18n';
import { KpiCard } from '@/pages/dashboard/KpiCard';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { EmptyState, PageLoadState } from '@/components/QueryState/QueryState';
import styles from './Reports.module.css';

const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_ZH = ['日', '一', '二', '三', '四', '五', '六'];

// 週期選擇只影響週回顧，避免連帶重畫完整區間的圖表。
function WeekPanel({ trades, asOf }: { trades: Trade[]; asOf: string }) {
  const reviewWeek = useUiStore((s) => s.reviewWeek);
  const reviewAllTime = useUiStore((s) => s.reviewAllTime);
  const setReviewPeriod = useUiStore((s) => s.setReviewPeriod);
  const weekOffset = reviewWeek ? weekOffsetForDate(reviewWeek, asOf) : -1;
  return <WeeklyReview trades={trades} asOf={asOf} weekOffset={weekOffset} history={reviewAllTime}
    onChange={(period) => setReviewPeriod(
      period.weekOffset === weekOffset ? reviewWeek : weekRange(period.weekOffset, asOf).from,
      period.history,
    )} />;
}

export function Reports() {
  const { t, i18n } = useTranslation();
  const metricsLang = toMetricsLang(i18n.language);
  const asOf = useLocalDate();
  const activeAccountIds = useUiStore((s) => s.activeAccountIds);
  const showCents = useUiStore((s) => s.showCents);
  const platforms = useUiStore((s) => s.platforms);
  const tradesQuery = useTrades(activeAccountIds);
  const { data: trades = [] } = tradesQuery;
  const issue = loadIssue({ [t('state.trades')]: tradesQuery });
  // R 值分佈用（2026-07 改版：pnl ÷ 使用者全部歷史平均虧損，不隨帳戶/日期篩選變動）。
  const isMobile = useMediaQuery('(max-width: 640px)');

  const activeAccounts = useMemo(
    () => platforms.flatMap((p) => p.accounts).filter((a) => activeAccountIds.includes(a.id)),
    [platforms, activeAccountIds],
  );
  const kpis = useMemo(() => computeKpis(trades, activeAccounts), [trades, activeAccounts]);
  const openDayPage = useUiStore((s) => s.openDayPage);
  const openMonth = useUiStore((s) => s.openMonthOverview);
  const [showDrawdown, setShowDrawdown] = useState(false);
  const openDrawdown = useCallback(() => setShowDrawdown(true), []);
  const kpiCards = useKpiCards(kpis, openDrawdown);

  // 週報上方的日期可切換。下方 KPI 永遠涵蓋所選帳戶的完整區間，資料順序不保證按日期排列。
  const span = useMemo(() => {
    let first = trades[0]?.date;
    let last = first;
    for (const { date } of trades) {
      if (date < first) first = date;
      if (date > last) last = date;
    }
    return { first, last };
  }, [trades]);

  const weekdayLabels = metricsLang === 'zh' ? WEEKDAYS_ZH : WEEKDAYS_EN;

  const weekday = useMemo<BarDatum[]>(
    () =>
      buildWeekdayWinRate(trades).map((w) => ({
        label: weekdayLabels[w.weekday],
        value: w.count ? w.winRate : null,
        color: 'var(--paper-mid)',
        display: w.count ? `${Number(w.winRate.toFixed(1))}% (${w.count})` : t('reports.noSample'),
      })),
    [trades, weekdayLabels, t],
  );

  const holding = useMemo(() => buildHoldingDistribution(trades, metricsLang), [trades, metricsLang]);
  const holdingData = useMemo<BarDatum[]>(
    () =>
      holding.buckets.map((b) => ({
        label: b.label,
        value: b.count,
        color: 'var(--chart-amber)',
        display: String(b.count),
      })),
    [holding],
  );

  const year = Number(asOf.slice(0, 4));
  const monthly = useMemo<BarDatum[]>(() =>
    buildMonthlyPerformance(trades, metricsLang, year).map((m) => {
      const [y, month] = m.month.split('-').map(Number);
      const label = fmtMonthYear(y, month - 1, metricsLang);
      return {
        label: metricsLang === 'zh' && !m.label.includes('-') ? m.month.slice(5) : m.label,
        value: m.pnl,
        color: pnlColor(m.pnl, true),
        display: `${t('kpi.subTrades', { count: m.count })} · ${fmtMoneyExact(m.pnl)}`,
        action: {
          label: metricsLang === 'zh' ? m.month.replace('-', ' / ') : label,
          name: t('calendar.reviewMonth', { month: label }), count: m.count, run: () => openMonth(m.month),
        },
      };
    }), [trades, metricsLang, year, t, openMonth]);

  const strategy = useMemo(() => buildStrategyStats(trades), [trades]);

  const hourly = useMemo(() => buildHourlyStats(trades), [trades]);
  const hourlyData = useMemo<BarDatum[]>(
    () =>
      hourly.buckets.map((b) => ({
        label: `${b.hour}:00`,
        value: b.pnl,
        color: pnlColor(b.pnl, true),
        display: `${fmtMoneyExact(b.pnl)} · ${b.winRate}% (${b.count})`,
      })),
    [hourly],
  );

  // 進階統計卡的列（連勝連敗、期望值、最佳/最差日）。
  const streakText = (n: number) =>
    n === 0 ? '—' : n > 0 ? t('reports.streakWin', { count: n }) : t('reports.streakLoss', { count: -n });
  const streak = (n: number) => n ? `${Math.abs(n)}${n > 0 ? 'W' : 'L'}` : '—';
  const advancedRows: {
    label: string; mark: React.ReactNode; value: string; spoken?: string; color?: string; date?: string;
  }[] = [
    {
      label: t('reports.currentStreak'), mark: <><Icon name="target" /> W/L</>,
      value: streak(kpis.currentStreak), spoken: streakText(kpis.currentStreak), color: pnlColor(kpis.currentStreak),
    },
    {
      label: t('reports.maxWinStreak'), mark: <><Icon name="highest" /> W</>,
      value: streak(kpis.maxWinStreak), spoken: streakText(kpis.maxWinStreak), color: 'var(--green)',
    },
    {
      label: t('reports.maxLossStreak'), mark: <><Icon name="highest" /> L</>,
      value: streak(-kpis.maxLossStreak), spoken: streakText(-kpis.maxLossStreak), color: 'var(--red)',
    },
    {
      label: t('reports.expectancy'), mark: 'EV',
      value: fmtSummary(kpis.expectancy, showCents), color: pnlColor(kpis.expectancy),
    },
    // 顏色照**實際數值**而非欄位語意。只賺不賠時「最差日」也是正值（例如 7/28 · +$280），
    // 硬套紅色等於用顏色說謊；反之全賠時「最佳日」也是負值。
    {
      label: t('reports.bestDay'), mark: <><Icon name="calendar" /><Icon name="highest" /></>,
      date: kpis.bestDay?.date,
      value: kpis.bestDay ? `${fmtShortDate(kpis.bestDay.date, metricsLang)} · ${fmtSummary(kpis.bestDay.pnl, showCents)}` : '—',
      color: kpis.bestDay ? pnlColor(kpis.bestDay.pnl) : undefined,
    },
    {
      label: t('reports.worstDay'), mark: <><Icon name="calendar" /><Icon name="lowest" /></>,
      date: kpis.worstDay?.date,
      value: kpis.worstDay ? `${fmtShortDate(kpis.worstDay.date, metricsLang)} · ${fmtSummary(kpis.worstDay.pnl, showCents)}` : '—',
      color: kpis.worstDay ? pnlColor(kpis.worstDay.pnl) : undefined,
    },
  ];

  if (issue) return <PageLoadState issue={issue} />;
  if (trades.length === 0) return <EmptyState />;

  return (
    <div className={styles.page}>
      <PageHeading scene="reports" title={t('reports.title')} detail={activeAccounts.length > 1 && <AccountScope compact />}>
        <CentsSwitch inline />
      </PageHeading>

      <WeekPanel trades={trades} asOf={asOf} />
      <h2 className={styles.sectionTitle}>
        <Icon name="infinity" size={23} hint={t('reports.allTimeStats')} />
        <span className="sr-only">{t('reports.allTimeStats')}</span>
        <time dateTime={span.first}>{span.first}</time>
        {span.first !== span.last && <> – <time dateTime={span.last}>{span.last}</time></>}
      </h2>
      <div className={styles.kpiRow} role="group" aria-label={t('reports.metrics')}>
        {/* 期望值/連勝為 Dashboard KPI 卡候選；Reports 已有進階統計卡呈現，避免重複。 */}
        {kpiCards
          .filter((vm) => vm.key !== 'expectancy' && vm.key !== 'streak')
          .map((vm) => (
            <KpiCard key={vm.key} vm={vm} compact={isMobile} />
          ))}
      </div>

      <PerformanceNotes breakEvenCount={kpis.breakEvenCount} legacyCount={kpis.legacyPnlCount} estimated={kpis.orderEstimated} />
      {showDrawdown && kpis.drawdown && (
        <DrawdownDialog details={kpis.drawdown} worstDay={kpis.worstDay} estimated={kpis.orderEstimated}
          onClose={() => setShowDrawdown(false)} />
      )}
      <div className={styles.grid}>
        <TradeBreakdowns key={activeAccountIds.join(',')} trades={trades} />
        <ChartCard title={t('reports.strategy')} icon="tags" caption={t('reports.strategyShort')}>
          {strategy.length === 0 ? <div className={styles.chartEmpty}>{t('reports.noTag')}</div> : (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col" aria-label={t('reports.colTag')}><Icon name="tags" size={17} /></th>
                  <th className={styles.num} scope="col" aria-label={t('reports.colTrades')}><Icon name="trades" size={17} /></th>
                  <th className={styles.num} scope="col" aria-label={t('reports.colWinRate')}><Icon name="trophy" size={17} /></th>
                  <th className={styles.num} scope="col" aria-label={t('reports.colAvgPnl')}>x̄ <Icon name="plusMinus" size={17} /></th>
                </tr>
              </thead>
              {(['strategy', 'market', 'source'] as const).map(key => {
                const rows = strategy.filter(row => tradeGroup(row.tag) === key);
                if (!rows.length) return null;
                const group = tradeGroups[key];
                return (
                  <tbody key={key} aria-label={t(group.title)}>
                    {key !== 'strategy' && (
                      <tr><th scope="rowgroup" colSpan={4}>
                        <Icon name={group.icon} size={15} /> {t(group.title)}
                      </th></tr>
                    )}
                    {rows.map(row => (
                      <tr key={row.tag}>
                        <td><span className={styles.tagChip}>{strategyLabel(row.tag, t)}</span></td>
                        <td className={styles.mono}>{row.count}</td>
                        <td className={styles.mono}>{row.winRate}%</td>
                        <td className={styles.mono} style={{ color: pnlColor(row.avgPnl) }}>{row.avgPnlText}</td>
                      </tr>
                    ))}
                  </tbody>
                );
              })}
            </table>
          )}
        </ChartCard>
        <ChartCard title={t('reports.winrateWeekday')} icon="trophy" caption={<Icon name="calendar" />}>
          <BarBlock label={t('reports.winrateWeekday')} data={weekday} yFmt={(v) => `${v}%`} percent />
        </ChartCard>
        <ChartCard title={t('reports.monthly')} icon="calendar" caption={<>M <Icon name="plusMinus" /></>}>
          <BarBlock label={t('reports.monthly')} data={monthly} yFmt={(value) => fmtMoney(value, 2)} yWidth={74}
            tableLabel={t('reports.monthlyTable')} />
        </ChartCard>
        <section className={styles.advanced} aria-label={t('reports.advanced')}>
          <h3 className="sr-only">{t('reports.advanced')}</h3>
          <dl>
            {advancedRows.map((row) => (
              <div key={row.label}>
                <dt className={styles.metricLabel} aria-label={row.label}>{row.mark}</dt>
                <dd style={{ color: row.color }}>
                  {row.date ? (
                    <button type="button" className={styles.dayLink}
                      aria-label={`${row.label} · ${row.value}`} onClick={() => row.date && openDayPage(row.date)}>
                      <span>{row.value}</span><Icon name="chevronRight" size={14} />
                    </button>
                  ) : row.spoken ? <abbr aria-label={row.spoken}>{row.value}</abbr> : row.value}
                </dd>
              </div>
            ))}
          </dl>
        </section>
        <ChartCard
          title={t('reports.holdingTime')} icon="clock" caption={t('reports.holdingShort')}
          empty={!holding.sampleCount ? t('reports.holdingEmpty') : undefined}
          headerRight={
            <span className={styles.avgHolding}>
              {holding.sampleCount > 0 && (
                <>
                  {t('reports.avgHolding')} · <span className={styles.mono}>{holding.avgText}</span> ·{' '}
                </>
              )}
              <TimeCoverage data={holding} label={t('reports.holdingSample', { n: holding.sampleCount, total: holding.totalCount })} />
            </span>
          }
        >
          {holding.sampleCount > 0 && (
            <BarBlock label={t('reports.holdingTime')} data={holdingData} showAllLabels note={t('reports.holdingBounds')} />
          )}
        </ChartCard>
        <ChartCard
          title={t('reports.hourly')} icon="enter" caption={t('reports.hourlyShort')}
          empty={!hourly.sampleCount ? t('reports.hourlyEmpty') : undefined}
          headerRight={
            <span className={styles.avgHolding}>
              <TimeCoverage data={hourly} label={t('reports.hourlySample', { n: hourly.sampleCount, total: hourly.totalCount })} />
              {hourly.sampleCount > 0 && ` · ${Intl.DateTimeFormat().resolvedOptions().timeZone}`}
            </span>
          }
        >
          {hourly.sampleCount > 0 && (
            <BarBlock label={t('reports.hourly')} data={hourlyData} yFmt={(value) => fmtMoney(value, 2)} yWidth={74} />
          )}
        </ChartCard>
      </div>
    </div>
  );
}

function TimeCoverage({ data, label }: { data: TimeSample; label: string }) {
  const { t } = useTranslation();
  const open = useUiStore((s) => s.openTradeModal);
  const multiple = useUiStore((s) => s.activeAccountIds.length > 1);
  const accounts = useAccountLabels();
  const { missing, sampleCount, totalCount } = data;
  const account = missing && accounts.get(missing.trade.accountId);
  const action = t(missing?.field === 'exitTime' ? 'reports.editExit' : 'reports.editEntry');
  return (
    <button type="button" className={styles.coverage}
      aria-label={missing ? [action, missing.trade.date, missing.trade.sym, label].join(' · ') : label}
      aria-description={account || undefined} aria-disabled={!missing || undefined} tabIndex={missing ? 0 : -1}
      onClick={() => { if (missing) open(missing.trade, null, missing.field); }}>
      <Icon name={missing ? 'history' : 'checkCircle'} size={17} />
      <strong>{sampleCount} / {totalCount}</strong>
      {missing && <>
        <time dateTime={missing.trade.date}>{missing.trade.date}</time>
        <span>{missing.trade.sym}</span>
        {multiple && <span>{account}</span>}
        <Icon name="pencil" size={16} />
      </>}
    </button>
  );
}

function ChartCard({
  title,
  icon,
  caption,
  empty,
  headerRight,
  children,
}: {
  title: string;
  icon: IconName;
  caption: React.ReactNode;
  empty?: string;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className={styles.card} aria-label={title} aria-description={empty} data-empty={empty ? '' : undefined}>
      <div className={styles.cardHeader}>
        <h3 className={styles.cardTitle} aria-label={title}><Icon name={icon} />{caption}</h3>
        {headerRight}
      </div>
      {children}
    </section>
  );
}
