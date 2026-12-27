import { PORTFOLIO } from '@/lib/apiConfig';
import { TradeLabel } from '@/features/trades/TradeLabel';
import { SolIndex } from '@/components/SolDial/SolIndex';
import { loadIssue } from '@/lib/loadIssue';
import { LoadNotice } from '@/components/QueryState/QueryState';
import { pnlColor } from '@/lib/outcomes';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccountScope } from '@/components/AccountScope/AccountScope';
import { StatMark } from '@/components/StatMark/StatMark';
import { Icon } from '@/components/Icon/Icon';
import { useAccountDirectory } from '@/features/settings/useAccountLabels';
import { AccountName } from '@/features/settings/AccountName';
import { useTrades } from '@/features/trades/useTrades';
import { useAllJournals } from '@/features/journal/useAllJournals';
import { InlineDailySummary } from '@/pages/journal/DailySummaryEditor';
import { ActionButton } from '@/components/Icon/ActionButton';
import { useAverageLoss } from '@/features/trades/useAverageLoss';
import { useInstruments } from '@/features/instruments/useInstruments';
import { useUiStore } from '@/store/uiStore';
import { isInAppEntry, monthOffsetFromKey } from '@/lib/route';
import { InvestmentLot } from '@/features/kpi/InvestmentLot';
import { etfSummary, twd } from '@/lib/etf';
import { isLegacyPnl } from '@/lib/metrics';
import { buildDayView, shiftISODate } from '@/lib/dayPage';
import { fmtFullDate, fmtMoneyExact } from '@/lib/format';
import { fmtPriceBySymbol } from '@/lib/priceFormat';
import { formatR } from '@/lib/tradeForm';
import { toMetricsLang } from '@/i18n';
import styles from './DayPage.module.css';

const WEEKDAY_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAY_ZH = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];

interface Props {
  /** 當日日期（ISO yyyy-MM-dd）。 */
  date: string;
}

/**
 * 整頁「當日頁」：點進某一天，一次看到當日績效、每日總結與當日全部交易。
 * 交易與它的筆記合併成同一份清單——一筆交易一列，有筆記的在同一列下方顯示摘要與標籤，
 * 不再另開一個「交易筆記」區塊重複列出同一筆交易。
 * 沒有交易的日子也能開（只顯示每日總結），解決「沒做交易但想總結盤面」沒有入口的問題。
 *
 * 日期導覽、績效、覆盤與明細各自保留位置，空白日也可以直接寫總結。
 * 交易與筆記跟隨 Topbar 選取的帳戶；每日總結不分帳戶、永遠顯示。
 */
export function DayPage({ date }: Props) {
  const { t, i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  const { names: accounts } = useAccountDirectory();
  const activeAccountIds = useUiStore((s) => s.activeAccountIds);
  const openDayPage = useUiStore((s) => s.openDayPage);
  const openTradeModal = useUiStore((s) => s.openTradeModal);
  const openDailySummary = useUiStore((s) => s.openDailySummary);
  const openJournalModal = useUiStore((s) => s.openJournalModal);

  const tradeQuery = useTrades(activeAccountIds);
  const journalQuery = useAllJournals();
  const [fromCalendar] = useState(() => {
    const state = useUiStore.getState();
    return state.tab === 'calendar' && state.calendarSelectedDate === date ? date : null;
  });
  const { data: trades = [] } = tradeQuery;
  const { data: journals = [] } = journalQuery;
  const tradeIssue = loadIssue({ [t('state.trades')]: tradeQuery });
  const noteIssue = loadIssue({ [t('state.journals')]: journalQuery });
  const { data: instruments = [] } = useInstruments();
  const { data: averageLossData } = useAverageLoss();
  const averageLoss = averageLossData?.averageLoss ?? null;

  const view = useMemo(() => buildDayView({ date, trades, journals, dailies: [] }), [date, trades, journals]);
  const { stats } = view;
  const investment = PORTFOLIO ? etfSummary(view.trades) : null;
  const digits = useUiStore(s => s.showCents ? 2 : 0);
  const populated = !tradeIssue && stats.trades > 0;
  const weekdayName = (lang === 'zh' ? WEEKDAY_ZH : WEEKDAY_EN)[view.weekday];
  // 交易 id → 該筆的筆記摘要（沒寫過筆記的交易不在表內）。
  const noteByTrade = useMemo(() => new Map(view.tradeItems.map((item) => [item.trade.id, item])), [view.tradeItems]);

  // 從 app 內點進來的（紀錄帶 inApp）等同瀏覽器上一頁；直接貼網址進來的回 Calendar，不離開 app。
  const goBack = () => {
    if (isInAppEntry(window.history.state)) window.history.back();
    else {
      const ui = useUiStore.getState();
      ui.selectCalendarDate(date);
      ui.setMonthOffset(monthOffsetFromKey(date.slice(0, 7)));
      ui.setTab('calendar');
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <ActionButton label={t('dayPage.back')} icon="arrowLeft" onClick={goBack} tone="soft" />
        <SolIndex page="calendar" className={styles.scene} />
        <div className={styles.titleWrap}>
          <h1 className={styles.title}>{fmtFullDate(date, lang)}</h1>
          <span className={styles.weekday}>{weekdayName}</span>
        </div>
        <div className={styles.dayNav}>
          <ActionButton label={t('dayPage.prevDay')} icon="chevronLeft" disabled={date === '1000-01-01'}
            onClick={() => openDayPage(shiftISODate(date, -1))} />
          <ActionButton label={t('dayPage.nextDay')} icon="chevronRight" disabled={date === '9999-12-31'}
            onClick={() => openDayPage(shiftISODate(date, 1))} />
        </div>
        <ActionButton className={styles.addTrade} label={t(PORTFOLIO ? 'portfolio.previewOn' : 'dayPage.addTrade', { date: fmtFullDate(date, lang) })} icon={PORTFOLIO ? 'calculate' : 'plus'}
          tone="primary" onClick={() => openTradeModal(null, date)} />
      </div>
      {activeAccountIds.length !== 1 && <div className={styles.context}><AccountScope compact /></div>}
      {investment ? <div className={styles.investmentStats} aria-busy={tradeIssue?.kind === 'loading'}>
        <Stat label={lang === 'zh' ? '投入成本（含費）' : 'Cost incl. fees'} value={populated ? twd(investment.cost, digits) : '—'} />
        <Stat label={lang === 'zh' ? '參考市值' : 'Est. value'} value={populated ? twd(investment.value, digits) : '—'} />
        <Stat label={lang === 'zh' ? '未實現損益' : 'Unrealized P&L'}
          value={populated ? twd(investment.pnl, digits) : '—'} color={populated ? pnlColor(investment.pnl) : 'var(--sub)'} />
        <Stat label={lang === 'zh' ? '簡單報酬率' : 'Simple return'}
          value={populated && investment.returnPct !== null ? investment.returnPct.toFixed(2) + '%' : '—'} />
        <small>{lang === 'zh' ? '僅計算這天買進的 ETF，市值以固定示意價格估算。'
          : 'Only purchases made on this date are included. Values use fixed illustrative prices.'}</small>
      </div> : <div className={styles.stats} aria-busy={tradeIssue?.kind === 'loading'}>
        <Stat label={t(view.trades.some(isLegacyPnl) ? 'tradeForm.booked' : 'dayDetail.netPnl')}
          value={populated ? fmtMoneyExact(stats.pnl) : '—'} color={populated ? pnlColor(stats.pnl) : 'var(--sub)'} />
        <Stat label={<StatMark icon="trophy" label={t('dayDetail.winRate')} />}
          value={populated ? `${stats.winRate}%` : '—'} color={populated ? undefined : 'var(--sub)'} />
        <Stat label={<StatMark icon="trades" label={t('dayDetail.trades')} />}
          value={tradeIssue ? '—' : String(stats.trades)} />
      </div>}

      <section className={styles.section} aria-labelledby="day-summary-h">
        <h2 id="day-summary-h" className="sr-only">{t('dayPage.summaryHeading')}</h2>
        <ActionButton className={styles.expand} icon="expand" size="sm" tone="soft" label={t('journal.writeSummary')}
          onClick={() => openDailySummary(date)} />
        <InlineDailySummary date={date} focusOnEntry={fromCalendar === date} />
      </section>

      <section className={styles.section} aria-labelledby="day-trades-h">
        <h2 id="day-trades-h" className="sr-only">{t('dayPage.tradesHeading')}</h2>
        {tradeIssue && <LoadNotice issue={tradeIssue} />}
        {!tradeIssue && !populated && <div className={styles.noTrades}>{t('dayPage.noTrades')}</div>}
        {populated && noteIssue && <LoadNotice issue={noteIssue} />}
        {populated && (
          <ul className={styles.list}>
            {view.trades.map((tr) => {
              const note = !noteIssue && noteByTrade.get(tr.id);
              return (
                <li key={tr.id}>
                  {PORTFOLIO ? <InvestmentLot lot={tr} onOpen={() => openJournalModal(tr, 'notes')} /> : <button type="button" className={styles.trade} data-return-focus={tr.id} onClick={() => openJournalModal(tr, 'notes')}>
                    <span
                      className={styles.badge}
                      style={{
                        background: tr.side === 'Long' ? 'var(--long-badge-bg)' : 'var(--short-badge-bg)',
                        color: tr.side === 'Long' ? 'var(--long-badge-ink)' : 'var(--short-badge-ink)',
                      }}
                    >
                      <Icon name={tr.side === 'Long' ? 'arrowUpRight' : 'arrowDownRight'} size={20} hint={t(tr.side === 'Long' ? 'tradelog.filterLong' : 'tradelog.filterShort')} />
                      <span className="sr-only">{t(tr.side === 'Long' ? 'side.long' : 'side.short')}</span>
                    </span>
                    <span className={styles.symCell}>
                      <span className={styles.sym}>{tr.sym}</span>
                      <span className={styles.meta}>
                        × {tr.qty}
                      </span>
                    </span>
                    <span className={styles.prices}>
                      {fmtPriceBySymbol(tr.entry, tr.sym, instruments)} → {fmtPriceBySymbol(tr.exit, tr.sym, instruments)}
                    </span>
                    <span className={styles.r}>{formatR(tr.pnl, averageLoss)}</span>
                    <span className={styles.pnl} style={{ color: pnlColor(tr.pnl) }}>
                      {fmtMoneyExact(tr.pnl)}
                    </span>
                    {activeAccountIds.length > 1 && (
                      <span className={styles.account}><AccountName entry={accounts.get(tr.accountId)} /></span>
                    )}

                    {note && (
                      <span className={styles.note}>
                        {note.snippet && <span className={styles.snippet}>{note.snippet}</span>}
                        {(note.mistakes.length > 0 || note.tags.length > 0 || note.screenshotCount > 0) && (
                          <span className={styles.chips}>
                            {note.mistakes.map((m) => (
                              <span key={`m-${m}`} className={`${styles.chip} ${styles.chipMistake}`}>
                                {m}
                              </span>
                            ))}
                            {note.tags.map((tag) => (
                              <TradeLabel key={`t-${tag}`} id={tag} className={styles.chip} />
                            ))}
                            {note.screenshotCount > 0 && (
                              <span className={styles.shots}>
                                <Icon name="image" size={12} />
                                {note.screenshotCount}
                              </span>
                            )}
                          </span>
                        )}
                      </span>
                    )}
                  </button>}
                  {PORTFOLIO && note && note.snippet && <p className={styles.investmentNote}>{note.snippet}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, color = 'var(--ink)' }: { label: React.ReactNode; value: string; color?: string }) {
  return (
    <div className={styles.stat}>
      <div className={styles.statLabel}>{label}</div>
      <div className={styles.statValue} style={{ color, '--digits': value.length } as React.CSSProperties}>
        {value}
      </div>
    </div>
  );
}
