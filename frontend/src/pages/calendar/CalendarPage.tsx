import { ChooseMonth } from '@/components/Topbar/OverviewMonth';
import { SolAmount } from '@/components/SolDial/SolAmount';
import { StatMark } from '@/components/StatMark/StatMark';
import { loadIssue } from '@/lib/loadIssue';
import { pnlColor } from '@/lib/outcomes';
import { useLayoutEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionButton } from '@/components/Icon/ActionButton';
import { PageHeading } from '@/components/PageHeading/PageHeading';
import { InlineDailySummary } from '@/pages/journal/DailySummaryEditor';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { Icon } from '@/components/Icon/Icon';
import { MonthNav } from '@/components/MonthNav/MonthNav';
import { useAutoMonthOffset } from '@/features/trades/useAutoMonthOffset';
import { MonthlySummary } from '@/features/calendar/MonthlySummary';
import { CalendarBlock } from '@/pages/dashboard/CalendarBlock';
import { JournalModal } from '@/pages/journal/JournalModal';
import { buildCalendar } from '@/lib/metrics';
import { PageLoadState } from '@/components/QueryState/QueryState';
import { useAccountDirectory } from '@/features/settings/useAccountLabels';
import { AccountName } from '@/features/settings/AccountName';
import { useTrades } from '@/features/trades/useTrades';
import { useAverageLoss } from '@/features/trades/useAverageLoss';
import { formatR } from '@/lib/tradeForm';
import { useUiStore } from '@/store/uiStore';
import { monthKeyFromOffset } from '@/lib/route';
import { toISODate } from '@/lib/today';
import { useLocalDate } from '@/lib/useLocalDate';
import { fmtMoneyExact, fmtMonthYear } from '@/lib/format';
import { toMetricsLang } from '@/i18n';
import type { Trade } from '@/types/trade';
import styles from './CalendarPage.module.css';
import { useInstruments } from '@/features/instruments/useInstruments';
import { fmtPriceBySymbol } from '@/lib/priceFormat';

const MONTHS_SHORT_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

interface Props {
  onDayChange?: (date: string | null) => void;
}

export function CalendarPage({ onDayChange }: Props) {
  // 價格顯示位數依商品 tickSize 決定（見 lib/priceFormat）；API 模式下這裡是後端權威值。
  const { data: instruments = [] } = useInstruments();
  const { t, i18n } = useTranslation();
  const isZh = toMetricsLang(i18n.language) === 'zh';
  const asOf = useLocalDate();
  const setMonthOffset = useUiStore((s) => s.setMonthOffset);
  const { names: accounts } = useAccountDirectory();
  const activeAccountIds = useUiStore((s) => s.activeAccountIds);
  const openDayPage = useUiStore((s) => s.openDayPage);
  const tradesQuery = useTrades(activeAccountIds);
  const { data: tradesData } = tradesQuery;
  const issue = loadIssue({ [t('state.trades')]: tradesQuery });
  const trades = useMemo(() => tradesData ?? [], [tradesData]);
  // 本月沒交易時，預設跳到最近有資料的月份（只做一次，見 useAutoMonthOffset）。
  const monthOffset = useAutoMonthOffset(tradesData);
  // R 值（2026-07 改版：pnl ÷ 使用者全部歷史平均虧損，不隨帳戶/日期篩選變動）。
  const { data: averageLossData } = useAverageLoss();
  const averageLoss = averageLossData?.averageLoss ?? null;

  const [journal, setJournal] = useState<{ open: boolean; trade: Trade | null }>({ open: false, trade: null });
  const selectedDate = useUiStore((s) => s.calendarSelectedDate);
  const selectDate = useUiStore((s) => s.selectCalendarDate);
  const selectedDay = selectedDate?.slice(0, 7) === monthKeyFromOffset(monthOffset) ? Number(selectedDate.slice(8)) : null;

  const calendar = useMemo(() => buildCalendar(monthOffset, trades), [monthOffset, trades]);

  const monthLabel = isZh ? calendar.summary.month.replace('-', ' / ') : fmtMonthYear(calendar.year, calendar.monthIdx, 'en');
  const mobile = useMediaQuery('(max-width: 640px)');
  const [focus, setFocus] = useState<{ date: string; trigger: HTMLButtonElement }>();
  const month = calendar.summary.month;
  const last = calendar.cells.reduce((n, cell) => cell.hasData && cell.day ? cell.day : n, 1);
  const activeDay = selectedDay ?? (asOf.startsWith(month) ? Number(asOf.slice(8)) : last);
  const turn = (delta: -1 | 1) => {
    if ((month === '1000-01' && delta < 0) || (month === '9999-12' && delta > 0)) return;
    setMonthOffset(monthOffset + delta);
  };
  const activeCell = calendar.cells.find((cell) => cell.day === activeDay);
  const activeDate = toISODate(new Date(calendar.year, calendar.monthIdx, activeDay));
  const unavailable = !!issue;
  // 手機上方的快速新增須跟隨眼前那一天，跨月時不覆寫使用者剛才挑的日期。
  useLayoutEffect(() => {
    if (!mobile || unavailable) return;
    onDayChange?.(activeDate);
    return () => onDayChange?.(null);
  }, [mobile, unavailable, activeDate, onDayChange]);
  const activeTrades = useMemo(
    () => trades.filter((tr) => tr.date === activeDate),
    [activeDate, trades],
  );

  // 週損益條的最大絕對值（供條寬正規化）
  const weekMaxAbs = useMemo(() => {
    const vals = calendar.weeks.filter((w) => w.stat.hasData).map((w) => Math.abs(w.stat.pnl));
    return Math.max(1, ...vals);
  }, [calendar]);

  const openTrade = (trade: Trade) => setJournal({ open: true, trade });

  if (issue) return <PageLoadState issue={issue} />;


  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        <PageHeading title={t('calendar.title')} scene="calendar"
          detail={<ChooseMonth month={calendar.summary.month} label={monthLabel} reset={() => setMonthOffset(0)} />} />
        <MonthlySummary summary={calendar.summary} />
        <MonthNav monthOffset={monthOffset} onChange={setMonthOffset} />
      </div>
      <CalendarBlock calendar={calendar} selected={mobile ? activeDay : selectedDay} onTurn={turn}
        onDayClick={(date, _cell, event) => {
          if (!mobile) {
            openDayPage(date);
            return;
          }
          event.currentTarget.focus({ preventScroll: true });
          setFocus({ date, trigger: event.currentTarget });
          selectDate(date);
        }} />

      {mobile && activeCell && (
        <section className={styles.dayCard} aria-labelledby="calendar-selected-day">
          <div className={styles.dayHead}>
            <h2 id="calendar-selected-day" className={styles.dayDate}>
              {isZh ? `${calendar.monthIdx + 1}/${activeDay}` : `${MONTHS_SHORT_EN[calendar.monthIdx]} ${activeDay}, ${calendar.year}`}
            </h2>
            <div className={styles.dayPnl} style={{ color: pnlColor(activeCell.pnl ?? 0) }}>
              <SolAmount text={activeCell.hasData ? fmtMoneyExact(activeCell.pnl ?? 0) : '—'} />
            </div>
            <ActionButton label={t('dayPage.openDayPage')} icon="expand" tone="soft" data-return-focus="calendar-day"
              onClick={() => openDayPage(activeDate)} />
          </div>
          {activeCell.hasData ? (
            <div className={styles.dayMeta}>
              <StatMark icon="trades" label={t('tradelog.countTrades', { count: activeCell.tradesCount })}>
                {activeCell.tradesCount}
              </StatMark>
              <span><StatMark icon="trophy" label={t('kpi.winrate')} /> {Math.round(activeCell.wins / activeCell.tradesCount * 100)}%</span>
            </div>
          ) : <div className={styles.dayMeta}>{t('dayPage.noTrades')}</div>}
          <InlineDailySummary date={activeDate} focusFrom={focus?.date === activeDate ? focus : undefined} />
          {activeTrades.map((tr) => (
            <button key={tr.id} type="button" className={styles.dayTradeRow} data-return-focus={tr.id} onClick={() => openTrade(tr)}>
              <span className={styles.dayBadge} data-side={tr.side}>
                <Icon name={tr.side === 'Long' ? 'arrowUpRight' : 'arrowDownRight'} hint={t(tr.side === 'Long' ? 'tradelog.filterLong' : 'tradelog.filterShort')} />
                <span className="sr-only">{t(tr.side === 'Long' ? 'side.long' : 'side.short')}</span>
              </span>
              <span className={styles.daySym}>{tr.sym} × {tr.qty}</span>
              <span className={styles.dayFlow}>
                {fmtPriceBySymbol(tr.entry, tr.sym, instruments)} → {fmtPriceBySymbol(tr.exit, tr.sym, instruments)}
              </span>
              <span className={styles.dayR}>{formatR(tr.pnl, averageLoss)}</span>
              <span className={styles.dayTradePnl} style={{ color: pnlColor(tr.pnl) }}>
                {fmtMoneyExact(tr.pnl)}
              </span>
              {activeAccountIds.length > 1 && (
                <span className={styles.account}><AccountName entry={accounts.get(tr.accountId)} /></span>
              )}
            </button>
          ))}
        </section>
      )}
      {mobile && calendar.summary.tradesCount > 0 && <section className={styles.weeklyCard} aria-label={t('calendar.weeklyPnl')}>
        <div className={styles.weeklyTitle}><StatMark icon="sum" label={t('calendar.weeklyPnl')} /> W</div>
        {calendar.weeks.map((week, wi) => {
          const barColor = pnlColor(week.stat.pnl, true);
          const width = week.stat.hasData ? Math.round((Math.abs(week.stat.pnl) / weekMaxAbs) * 100) : 0;
          return (
            <div key={wi} className={styles.weeklyRow}>
              <span className={styles.weeklyLabel}>W{wi + 1}</span>
              <span className={styles.weeklyTrack}>
                <span className={styles.weeklyBar} style={{ width: `${width}%`, background: barColor }} />
              </span>
              <span className={styles.weeklyWin}>
                {week.stat.hasData ? <><StatMark icon="trophy" label={t('kpi.winrate')} /> {week.stat.winRate}%</> : '—'}
              </span>
              <span className={styles.weeklyPnlVal} style={{ color: pnlColor(week.stat.pnl) }}>
                {week.stat.hasData ? fmtMoneyExact(week.stat.pnl) : '—'}
              </span>
            </div>
          );
        })}
      </section>}
      <JournalModal startWriting open={journal.open} onClose={() => setJournal((j) => ({ ...j, open: false }))} trade={journal.trade} />
    </div>
  );
}
