import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccountScope } from '@/components/AccountScope/AccountScope';
import { Icon } from '@/components/Icon/Icon';
import { PageHeading } from '@/components/PageHeading/PageHeading';
import { EmptyState, PageLoadState } from '@/components/QueryState/QueryState';
import { CentsSwitch } from '@/features/kpi/MetricSwitch';
import { useTrades } from '@/features/trades/useTrades';
import { toMetricsLang } from '@/i18n';
import { etfName, etfSummary, holdingsByFund, monthlyPurchases, twd } from '@/lib/etf';
import { fmtMonthYear, fmtShortDate } from '@/lib/format';
import { loadIssue } from '@/lib/loadIssue';
import { pnlColor } from '@/lib/outcomes';
import { useUiStore } from '@/store/uiStore';
import type { Trade } from '@/types/trade';
import styles from './Allocation.module.css';

const colors: Record<string, string> = {
  '0050': 'var(--sun)', '006208': 'var(--green)', '00692': '#829ba1',
  '0056': '#d5a04b', '00878': 'var(--ink)', '00713': '#a57865',
};

type Lang = 'zh' | 'en';
type Holdings = ReturnType<typeof holdingsByFund>;

function Ring({ funds, selected, lang }: { funds: Holdings; selected: string; lang: Lang }) {
  const focus = funds.find(f => f.symbol === selected);
  return (
    <div className={styles.ring} aria-hidden="true">
      <svg viewBox="0 0 240 240" fill="none" strokeWidth={22}>
        <circle cx="120" cy="120" r="116" pathLength="120" stroke="var(--line-strong)"
          strokeWidth="5" strokeDasharray=".14 .86" />
        <g transform="rotate(-90 120 120)">
          {funds.map(({ symbol, weight }, index) => {
            const start = funds.slice(0, index).reduce((sum, fund) => sum + fund.weight, 0);
            const gap = funds.length === 1 ? 0 : Math.min(0.65, weight / 5);
            return <circle key={symbol} cx="120" cy="120" r="93" pathLength="100"
              stroke={colors[symbol]} opacity={!focus || symbol === selected ? 1 : 0.22}
              strokeDasharray={`${weight - gap} ${100 - weight + gap}`} strokeDashoffset={-start} />;
          })}
        </g>
      </svg>
      <div className={styles.ringCenter}>
        <span>{focus ? focus.symbol : lang === 'zh' ? '持有檔數' : 'ETFs held'}</span>
        <strong>{focus ? focus.weight.toFixed(1) + '%' : funds.length}</strong>
      </div>
    </div>
  );
}

function Contributions({ lots, lang, digits, symbol }: { lots: Trade[]; lang: Lang; digits: number; symbol: string }) {
  const zh = lang === 'zh';
  const [months, setMonths] = useState(12);
  const [picked, setPicked] = useState('');
  const openDay = useUiStore(s => s.openDayPage);
  const series = monthlyPurchases(lots).slice(-months);
  const current = series.find(item => item.month === picked) ?? series.at(-1);
  if (!current) return null;
  const high = Math.max(1, ...series.map(item => item.cost));
  const label = (key: string) => fmtMonthYear(Number(key.slice(0, 4)), Number(key.slice(-2)) - 1, lang);
  const days = [...new Set(current.lots.map(l => l.date))].sort();
  return (
    <section className={styles.contributions}>
      <div className={styles.heading}>
        <h2>{symbol && symbol + ' · '}{zh ? '每月投入' : 'Monthly contributions'}</h2>
        <div className={styles.periods} role="group" aria-label={zh ? '顯示月數' : 'Months to show'}>
          {[6, 12, 0].map(n => <button type="button" key={n} aria-pressed={n === months}
            onClick={() => { setMonths(n); setPicked(''); }}>
            {n ? n + (zh ? ' 個月' : 'M') : zh ? '全部' : 'All'}
          </button>)}
        </div>
      </div>
      <div className={styles.chart} role="group" aria-label={zh ? '選擇投入月份' : 'Select contribution month'}>
        {series.map(({ month, cost }) => (
          <button type="button" key={month} aria-pressed={month === current.month}
            aria-label={label(month) + ' · ' + twd(cost, 2)} title={label(month) + ' · ' + twd(cost, 2)}
            onClick={() => setPicked(month)}>
            <span className={styles.column}><i style={{ height: cost ? Math.max(1, cost / high * 100) + '%' : 0 }} /></span>
            <span>{month.slice(-2)}</span>
          </button>
        ))}
      </div>
      <div className={styles.monthTotal} aria-live="polite">
        <h3>{label(current.month)}</h3>
        <strong>{twd(current.cost, digits)}</strong>
      </div>
      {days.length === 0 && <p className={styles.hint}>{zh ? '這個月未投入' : 'No purchases this month'}</p>}
      {days.map(day => {
        const purchases = current.lots.filter(l => l.date === day);
        return <button className={styles.day} type="button" key={day} onClick={() => openDay(day)}>
          <time dateTime={day}>{fmtShortDate(day, lang)}</time>
          <span>{purchases.map(l => l.sym).join(' · ')}</span>
          <b>{twd(etfSummary(purchases).cost, digits)}</b><Icon name="chevronRight" size={14} />
        </button>;
      })}
    </section>
  );
}

function Breakdown({ trades, lang }: { trades: Trade[]; lang: Lang }) {
  const zh = lang === 'zh';
  const digits = useUiStore(s => s.showCents ? 2 : 0);
  const [selected, setSelected] = useState('');
  const funds = holdingsByFund(trades);
  const symbol = funds.find(f => f.symbol === selected)?.symbol ?? '';
  const lots = symbol ? trades.filter(l => l.sym === symbol) : trades;
  const { cost, value, pnl, returnPct } = etfSummary(lots);
  const scope = symbol ? symbol + ' · ' + etfName(symbol, lang) : zh ? '全部 ETF' : 'All ETFs';
  return (
    <>
      <div className={styles.summary} aria-live="polite" role="group" aria-label={scope}>
        <div><span>{zh ? '投入成本' : 'Cost basis'}</span><b>{twd(cost, digits)}</b></div>
        <div><span>{zh ? '參考市值' : 'Est. value'}</span><b>{twd(value, digits)}</b></div>
        <div><span>{zh ? '未實現損益' : 'Unrealized P&L'}</span><b style={{ color: pnlColor(pnl) }}>{twd(pnl, digits)}</b></div>
        <div><span>{zh ? '簡單報酬率' : 'Simple return'}</span>
          <b style={{ color: pnlColor(pnl) }}>{returnPct == null ? '—' : returnPct.toFixed(2) + '%'}</b>
        </div>
      </div>
      <div className={styles.layout}>
        <section>
          <div className={styles.heading}>
            <h2>{zh ? '市值占比' : 'Weight by value'}</h2>
            <button type="button" className={styles.reset} aria-pressed={!symbol} onClick={() => setSelected('')}>
              {zh ? '全部 ETF' : 'All ETFs'}
            </button>
          </div>
          <div className={styles.distribution}>
            <Ring funds={funds} selected={symbol} lang={lang} />
            <div className={styles.funds} role="group" aria-label={zh ? '依 ETF 篩選' : 'Filter by ETF'}>
              {funds.map(f => (
                <button type="button" key={f.symbol} className={styles.fund} aria-pressed={symbol === f.symbol}
                  onClick={() => setSelected(f.symbol === symbol ? '' : f.symbol)}>
                  <i style={{ background: colors[f.symbol] }} />
                  <span><b>{f.symbol}</b> {etfName(f.symbol, lang)}
                    <small>{f.shares.toLocaleString('en-US')}{zh ? ' 股' : ' shares'} · {twd(f.value, digits)}</small>
                  </span>
                  <b>{f.weight.toFixed(1)}%</b>
                </button>
              ))}
            </div>
          </div>
          <p className={styles.hint}>{zh ? '選擇一檔 ETF，查看這檔的累計成本和每月投入。'
            : 'Select an ETF to see its cost and monthly contributions.'}</p>
        </section>
        <Contributions key={symbol} symbol={symbol} lots={lots} digits={digits} lang={lang} />
      </div>
      <p className={styles.disclosure}>{zh
        ? '每筆買進含 NT$1 示意手續費，股數全數持有。市值按固定示意價計算，未計入配息與稅負。簡單報酬率為未實現損益除以投入成本，未年化。'
        : 'All shares are held. Cost includes a simulated NT$1 fee per order. Values use fixed sample prices and exclude dividends and taxes. Simple return is unrealized P&L divided by cost, without annualization.'}</p>
    </>
  );
}

export function Allocation() {
  const { t, i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  const ids = useUiStore(s => s.activeAccountIds);
  const query = useTrades(ids);
  const issue = loadIssue({ [t('state.trades')]: query });
  if (issue) return <PageLoadState issue={issue} />;
  return (
    <div className={styles.page}>
      <PageHeading scene="reports" title={t('reports.title')} detail={<AccountScope compact />}>
        <CentsSwitch inline />
      </PageHeading>
      {query.data?.length
        ? <Breakdown key={ids.join(',')} trades={query.data} lang={lang} />
        : <EmptyState message={t('dashboard.noPeriodTrades')} />}
    </div>
  );
}
