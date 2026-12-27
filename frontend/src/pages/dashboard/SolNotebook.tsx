import { OverviewMonth } from '@/components/Topbar/OverviewMonth';
import { SolAmount } from '@/components/SolDial/SolAmount';
import { memo, useCallback, useMemo, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { toMetricsLang } from '@/i18n';
import { Icon } from '@/components/Icon/Icon';
import { SolDial } from '@/components/SolDial/SolDial';
import { useCalendarNavigation } from '@/features/calendar/useCalendarNavigation';
import { useMonthSwipe } from '@/features/calendar/useMonthSwipe';
import { useDailySummaries } from '@/features/journal/useDailySummaries';
import { fmtFullDate, fmtMoneyExact, fmtMonthYear, fmtPct } from '@/lib/format';
import { PORTFOLIO } from '@/lib/apiConfig';
import { compactCost, costLabel, etfCalendar } from '@/features/kpi/etfCalendar';
import { parseISODate } from '@/lib/today';
import { currentReviewDate, latestTradeDate } from '@/lib/calendarMonth';
import { monthCurve, type buildCalendar } from '@/lib/metrics';
import { pnlTone, summarizeOutcomes } from '@/lib/outcomes';
import { solLabel } from '@/lib/solDial';
import { useUiStore } from '@/store/uiStore';
import type { Trade } from '@/types/trade';
import { MonthCurve } from './MonthCurve';
import { DayLeaf } from './DayLeaf';
import styles from './SolNotebook.module.css';

interface Props {
  calendar: ReturnType<typeof buildCalendar>;
  trades: Trade[];
  today: string;
  monthOffset: number;
  onReview: () => void;
}

const weekdays = {
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  zh: ['日', '一', '二', '三', '四', '五', '六'],
};

function Total({ amount, value }: { amount: string; value: number }) {
  return (
    <data value={value} className={styles.amount} style={{ '--length': amount.length } as CSSProperties}>
      <SolAmount text={amount} />
    </data>
  );
}

export const SolNotebook = memo(function SolNotebook({ calendar, trades, today, monthOffset, onReview }: Props) {
  const { t, i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  const { year, monthIdx, summary, cells } = calendar;
  const { month } = summary;
  const investments = useMemo(() => PORTFOLIO ? etfCalendar(calendar, trades) : null, [calendar, trades]);
  const showCents = useUiStore(s => s.showCents);
  const moneyText = useCallback((amount: number) => PORTFOLIO ? costLabel(amount, showCents) : fmtMoneyExact(amount), [showCents]);
  const total = moneyText(investments?.cost ?? summary.pnl);
  const curve = useMemo(() => investments ? { points: investments.points, winRate: null } : monthCurve(calendar), [calendar, investments]);
  const daily = useMemo(() => investments?.daily ?? cells.filter((cell) => cell.day).map((cell) => cell.pnl), [cells, investments]);
  const factor = useMemo(() => PORTFOLIO ? null : summarizeOutcomes(trades.filter((trade) => trade.date.startsWith(month))).profitFactor, [trades, month]);
  const heading = fmtMonthYear(year, monthIdx, lang);
  const setMonthOffset = useUiStore((s) => s.setMonthOffset);
  const selected = useUiStore((s) => s.overviewDays[month]);
  const select = useUiStore((s) => s.selectOverviewDate);
  const grid = useUiStore((s) => s.overviewGrid);
  const setGrid = useUiStore((s) => s.setOverviewGrid);
  const hidden = useUiStore((s) => s.overviewHidden);
  const toggleHidden = useUiStore((s) => s.toggleOverviewHidden);
  const [focus, setFocus] = useState<{ date: string; trigger: HTMLButtonElement }>();
  const [preview, setPreview] = useState<number | null>(null);
  const { data: entries } = useDailySummaries();
  const marked = useMemo(() => new Set(entries?.map((entry) => entry.entryDate)), [entries]);
  const iso = useCallback((n: number) => `${month}-${String(n).padStart(2, '0')}`, [month]);
  // 歷史月份的預設仍是該月最後一個交易日。空月保留直達最近交易日的捷徑。
  const last = cells.reduce((day, cell) => cell.hasData && cell.day ? cell.day : day, 1);
  const latest = useMemo(() => latestTradeDate(trades, today), [trades, today]);
  const date = today.startsWith(month) ? currentReviewDate(today, latest, selected) : selected ?? iso(last);
  const day = Number(date.slice(-2));
  const shown = preview && preview <= daily.length ? preview : day;
  const week = useMemo(() => new Intl.DateTimeFormat(lang === 'zh' ? 'zh-TW' : 'en-US', { weekday: 'long' }), [lang]);
  const monthName = useMemo(() => lang === 'zh' ? monthIdx + 1
    : parseISODate(iso(1)).toLocaleDateString('en-US', { month: 'short' }), [iso, monthIdx, lang]);
  const unavailable = useCallback(() => setGrid(true), [setGrid]);
  const turn = (delta: -1 | 1) => {
    if ((delta < 0 && month === '1000-01') || (delta > 0 && month === '9999-12')) return;
    setFocus(undefined);
    setMonthOffset(monthOffset + delta);
  };
  const browse = useCallback((next: string) => {
    setFocus(undefined);
    setPreview(null);
    select(next);
  }, [select]);
  const selectDay = useCallback((n: number) => browse(iso(n)), [browse, iso]);
  const write = (key: string, trigger: HTMLButtonElement) => {
    trigger.focus({ preventScroll: true });
    setFocus({ date: key, trigger });
    select(key);
  };
  const nav = useCalendarNavigation(year, monthIdx, day, browse);
  const swipe = useMonthSwipe(turn);
  const dayTrades = useMemo(() => trades.filter((trade) => trade.date === date), [trades, date]);
  const center = daily[shown - 1];
  const centerText = hidden ? '••••' : center === null ? t('sol.noTrades') : moneyText(center);
  // 預覽換日不改變其他日期的金額、讀屏標籤或座標。
  const calendarDays = useMemo(() => cells.map((cell) => {
    const n = cell.day;
    if (!n) return null;
    const key = iso(n);
    const value = daily[n - 1];
    const money = value === null || hidden ? null : moneyText(value);
    const full = fmtFullDate(key, lang);
    const label = hidden ? full : money === null ? t('dayPage.emptyDayAria', { day: n }) : t('dashboard.dayCellAria', {
      day: n, pnl: money, count: cell.tradesCount, winRate: Math.round(100 * cell.wins / cell.tradesCount),
    });
    const noted = !hidden && marked.has(key);
    const description = noted ? `${full} · ${t('journal.dailyTitle')}` : full;
    const position = grid ? undefined : solLabel(n, daily.length);
    return { cell, n, key, money, label, noted, description, position };
  }), [cells, iso, hidden, lang, t, marked, grid, daily, moneyText]);
  const buttons = calendarDays.map((item, i) => {
    if (!item) return grid ? <span key={i} aria-hidden="true" /> : null;
    const { cell, n, key, money, label, noted, description, position } = item;
    return (
      <button key={key} type="button" {...nav.day(n)} data-date={key}
        className={grid ? styles.cell : styles.label}
        style={position} aria-label={label} aria-description={description}
        aria-pressed={key === date} data-tone={hidden || cell.pnl === null ? undefined : PORTFOLIO ? 'cost' : pnlTone(cell.pnl)}
        data-shown={shown === n || undefined} onClick={(e) => hidden ? browse(key) : write(key, e.currentTarget)}>
        <span>{n}</span>
        {grid && money !== null && (
          <span className={styles.dayMoney} data-long={money.length > 10 || undefined}>
            <span>{money}</span><b>{PORTFOLIO ? compactCost(daily[n - 1] ?? 0) : !cell.pnl ? '0' : cell.pnl < 0 ? '−' : '+'}</b>
          </span>
        )}
        {noted && <i aria-hidden="true" />}
      </button>
    );
  });

  return (
    <div className={styles.notebook}
      data-investment={PORTFOLIO || undefined} data-grid={grid || undefined} data-hidden={hidden || undefined}>
      <OverviewMonth date={date} />
      <section className={styles.summary} aria-label={t('calendar.summary')}>
        <div className={styles.legend}>
          <h2 aria-label={heading}>{t(summary.hasLegacyPnl && !hidden ? 'sol.booked' : 'sol.net', { month: monthName })}</h2>
          <button type="button" aria-label={t(hidden ? 'sol.show' : 'sol.hide')} aria-pressed={hidden} onClick={toggleHidden}>
            <Icon name={hidden ? 'eyeOff' : 'eye'} size={18} />
          </button>
        </div>
        {hidden || !summary.tradesCount ? (
          <div className={styles.none}>
            <span aria-label={t(hidden ? 'sol.skipped' : 'calendar.noData')}>{hidden ? '••••' : '—'}</span>
            {!hidden && latest && <button type="button" className={styles.recent}
              aria-label={t('sol.lastTrade', { date: fmtFullDate(latest, lang) })}
              onClick={() => {
                browse(latest);
                requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`button[data-date="${latest}"]`)?.focus({ preventScroll: true }));
              }}>
              <Icon name="calendar" size={17} /><time dateTime={latest}>{latest.replaceAll('-', '/')}</time>
              <Icon name="arrowRight" size={16} />
            </button>}
          </div>
        ) : (
          <button type="button" className={styles.total} aria-label={t('calendar.reviewMonth', { month: heading })}
            aria-description={PORTFOLIO ? total : `${t(summary.hasLegacyPnl ? 'tradeForm.booked' : 'kpi.netpnl')} ${total}`}
            onClick={onReview}>
            <Total amount={total} value={investments?.cost ?? summary.pnl} />
          </button>
        )}
        {investments ? <dl className={styles.facts}>
          <div><dt>{lang === 'zh' ? '股數' : 'Shares'}</dt><dd>{hidden ? '—' : investments.shares.toLocaleString('en-US')}</dd></div>
          <div><dt>{lang === 'zh' ? '買進日' : 'Days'}</dt><dd>{hidden ? '—' : investments.days}</dd></div>
          <div><dt>ETF</dt><dd>{hidden ? '—' : investments.funds}</dd></div>
        </dl> : <dl className={styles.facts}>
          <div><dt>{t('dayDetail.winRate')}</dt><dd>{hidden || curve.winRate === null ? '—' : fmtPct(curve.winRate)}</dd></div>
          <div><dt>{t('kpi.pf')}</dt><dd>{hidden || factor === null ? '—' : factor.toFixed(2)}</dd></div>
          <div><dt>{t('dayDetail.trades')}</dt><dd>{hidden ? '—' : summary.tradesCount}</dd></div>
        </dl>}
        {!hidden && summary.tradesCount > 0 && (
          <MonthCurve key={month} points={curve.points} date={iso(shown)}
            onPreview={setPreview} onSelect={selectDay} />
        )}
      </section>

      <div className={styles.calendar} {...nav.grid}>
        {grid ? (
          <div className={styles.grid} {...swipe}>
            {weekdays[lang].map((label) => <span key={label} className={styles.week}>{label}</span>)}
            {buttons}
          </div>
        ) : (
          <SolDial values={daily} day={shown} currentDay={day} hidden={hidden} onUnavailable={unavailable}
            onPreview={setPreview} onSelect={selectDay}>
            {buttons}
            <button type="button" className={styles.center}
              disabled={hidden} aria-label={hidden ? fmtFullDate(date, lang) : t('sol.write', { date: fmtFullDate(date, lang) })}
              aria-description={hidden ? undefined : centerText}
              onClick={(e) => write(date, e.currentTarget)}>
              <span>{week.format(parseISODate(iso(shown)))}</span>
              <strong>{String(shown).padStart(2, '0')}</strong>
              <span style={{ '--length': centerText.length } as CSSProperties}>{centerText}</span>
            </button>
          </SolDial>
        )}
      </div>
      <DayLeaf date={date} trades={dayTrades} value={daily[day - 1]} onSelect={browse}
        focusFrom={focus?.date === date ? focus : undefined} hidden={hidden} grid={grid} />
    </div>
  );
});
