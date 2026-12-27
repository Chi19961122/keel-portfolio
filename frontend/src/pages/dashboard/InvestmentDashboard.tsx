import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import { PageLoadState } from '@/components/QueryState/QueryState';
import { SegmentedControl, type SegmentOption } from '@/components/SegmentedControl/SegmentedControl';
import { useAutoMonthOffset } from '@/features/trades/useAutoMonthOffset';
import { useTrades } from '@/features/trades/useTrades';
import { toMetricsLang } from '@/i18n';
import { etfName, etfSummary, holdingsByFund, twd } from '@/lib/etf';
import { fmtMonthYear, fmtFullDate } from '@/lib/format';
import { loadIssue } from '@/lib/loadIssue';
import { buildCalendar, tradesInRange, type EquityRange } from '@/lib/metrics';
import { pnlTone } from '@/lib/outcomes';
import { useLocalDate } from '@/lib/useLocalDate';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { useUiStore, type KpiVisibility } from '@/store/uiStore';
import type { Trade } from '@/types/trade';
import { CustomizePopover } from './CustomizePopover';
import { KpiCard, type KpiCardVM } from './KpiCard';
import { MobileMetrics } from './MobileMetrics';
import { SolNotebook } from './SolNotebook';
import styles from './Dashboard.module.css';
import theme from './InvestmentDashboard.module.css';

const ranges = ['all', 'month', 'quarter', 'year'] as const;

// 只沿用既有顯示偏好的儲存鍵與版面位置，計算與名稱皆來自 ETF 買進批次。
function cardsFor(lots: Trade[], zh: boolean, digits: number) {
  const { cost, value, pnl, shares, returnPct, count } = etfSummary(lots);
  const cards: (KpiCardVM & { key: keyof KpiVisibility })[] = [
    { key: 'netpnl', label: zh ? '投入成本' : 'Cost basis', value: twd(cost, digits), valueColor: 'ink' },
    { key: 'winrate', label: zh ? '參考市值' : 'Est. value', value: twd(value, digits), valueColor: 'ink' },
    { key: 'pf', label: zh ? '未實現損益' : 'Unrealized P&L', value: twd(pnl, digits), valueColor: pnlTone(pnl) },
    { key: 'avgwl', label: zh ? '簡單報酬率' : 'Simple return', value: returnPct == null ? '—' : returnPct.toFixed(2) + '%', valueColor: pnlTone(pnl) },
    { key: 'maxdd', label: zh ? '持有股數' : 'Shares', value: shares.toLocaleString('en-US'), valueColor: 'ink' },
    { key: 'balance', label: zh ? 'ETF 檔數' : 'ETFs', value: String(new Set(lots.map(t => t.sym)).size), valueColor: 'ink' },
    { key: 'expectancy', label: zh ? '買進批次' : 'Purchases', value: String(count), valueColor: 'ink' },
    { key: 'streak', label: zh ? '買進天數' : 'Purchase days', value: String(new Set(lots.map(t => t.date)).size), valueColor: 'ink' },
  ];
  return cards;
}

export function InvestmentDashboard() {
  const { t, i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  const zh = lang === 'zh';
  const today = useLocalDate();
  const mobile = useMediaQuery('(max-width: 640px)');
  const activeAccounts = useUiStore(s => s.activeAccountIds);
  const hidden = useUiStore(s => s.overviewHidden);
  const visible = useUiStore(s => s.kpiVisible);
  const digits = useUiStore(s => s.showCents ? 2 : 0);
  const range = useUiStore(s => s.dashboardRange);
  const setRange = useUiStore(s => s.setDashboardRange);
  const openMonth = useUiStore(s => s.openMonthOverview);
  const openDay = useUiStore(s => s.openDayPage);
  const setTab = useUiStore(s => s.setTab);
  const metrics = useRef<HTMLDivElement>(null);
  const query = useTrades(activeAccounts);
  const issue = loadIssue({ [t('state.trades')]: query });
  const offset = useAutoMonthOffset(query.data, range.startsWith('month:') ? range.slice(6) : undefined);
  const trades = useMemo(() => query.data ?? [], [query.data]);
  const calendar = useMemo(() => buildCalendar(offset, trades), [offset, trades]);
  const lots = useMemo(() => tradesInRange(trades, range, today), [trades, range, today]);
  const holdings = useMemo(() => holdingsByFund(lots), [lots]);
  const cards = cardsFor(lots, zh, digits);
  const shown = cards.filter(card => visible[card.key]);
  const cols = shown.length > 6 ? 4 : Math.max(1, shown.length);
  const [previous, setPrevious] = useState<EquityRange | null>(null);
  const month = range.startsWith('month:') ? range : previous;
  const options: SegmentOption<EquityRange>[] = ranges.map(key => ({
    key, label: t('range.' + key),
    ...(key === 'all' ? { icon: 'infinity' as const } : { mark: key[0].toUpperCase() }),
  }));
  if (month) {
    const [year, number] = month.slice(6).split('-').map(Number);
    options.push({ key: month, label: fmtMonthYear(year, number - 1, lang), mark: month.slice(6).replace('-', '/') });
  }
  const dates = [...new Set(lots.map(lot => lot.date))].sort().reverse();
  if (issue) return <PageLoadState issue={issue} />;

  return (
    <div className={styles.page}>
      <SolNotebook calendar={calendar} trades={trades} today={today} monthOffset={offset}
        onReview={() => { openMonth(calendar.summary.month); metrics.current?.focus(); }} />
      {!hidden && <>
        <div className={styles.header}>
          <div>
            <h1 className={styles.title}>{t('dashboard.title')}</h1>
            <div className={styles.subtitle}>
              {zh ? '依買進日篩選持有批次 · 新台幣' : 'Holdings by purchase date · TWD'}
            </div>
          </div>
          <div className={styles.rangePicker} role="group" aria-label={t('dashboard.period')}>
            <SegmentedControl<EquityRange> size="sm" value={range} onChange={next => {
              if (range.startsWith('month:')) setPrevious(range);
              setRange(next);
            }} options={options} />
          </div>
          <CustomizePopover mobile={mobile} investmentCards={cards} />
        </div>
        <div ref={metrics} tabIndex={-1} className={styles.metrics} role="group" aria-label={t('dashboard.metrics')}>
          {!shown.length ? <span className={styles.subtitle}>{t('dashboard.allHidden')}</span> : mobile
            ? <MobileMetrics cards={shown} />
            : <div className={styles.kpiRow} style={{ '--kpi-cols': cols } as CSSProperties}>
              {shown.map((vm, index) => <KpiCard key={vm.key} vm={vm} rowStart={index % cols === 0} />)}
            </div>}
        </div>
        <div className={theme.note}>
          <span>{zh ? '成本含手續費。報酬率以未實現損益除以投入成本，採固定示意價格。'
            : 'Cost includes fees. Simple return is unrealized P&L divided by cost, using illustrative prices.'}</span>
          <button className={styles.latest} onClick={() => setTab('reports')}>
            {zh ? '查看配置' : 'View allocation'}<Icon name="arrowRight" size={18} />
          </button>
        </div>
        {lots.length ? <div className={theme.details}>
          <section>
            <h2>{zh ? '各檔平均成本' : 'Cost per share'}</h2>
            <div className={theme.columns}>
              <span>ETF</span><span>{zh ? '平均成本' : 'Avg. cost'}</span><span>{zh ? '參考價' : 'Reference'}</span>
            </div>
            {holdings.map(fund => (
              <div key={fund.symbol} className={theme.fund}>
                <div><strong>{fund.symbol}</strong><small>{etfName(fund.symbol, lang)}</small></div>
                <span>{twd(fund.averageCost, 2)}</span>
                <span>{twd(fund.price, 2)}</span>
              </div>
            ))}
          </section>
          <section>
            <h2>{zh ? '最近投入' : 'Recent purchases'}</h2>
            {dates.slice(0, 5).map(date => {
              const daily = etfSummary(lots.filter(lot => lot.date === date));
              return <button key={date} type="button" className={theme.purchase} onClick={() => openDay(date)}>
                <time dateTime={date}>{fmtFullDate(date, lang)}</time>
                <span>{twd(daily.cost, digits)}</span><Icon name="chevronRight" size={16} />
              </button>;
            })}
            <button className={styles.latest} onClick={() => setTab('tradelog')}>
              {zh ? '所有買進批次' : 'All purchases'}<Icon name="arrowRight" size={17} />
            </button>
          </section>
        </div> : <section className={styles.emptyPeriod}>
          <h2>{t('dashboard.noPeriodTrades')}</h2>
          {trades.length > 0 && <button className={styles.latest} onClick={() => setRange('all')}>{t('dashboard.viewAll')}</button>}
        </section>}
      </>}
    </div>
  );
}
