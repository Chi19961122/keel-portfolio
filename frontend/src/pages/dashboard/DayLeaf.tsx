import { PORTFOLIO } from '@/lib/apiConfig';
import { memo, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { toMetricsLang } from '@/i18n';
import { Icon } from '@/components/Icon/Icon';
import { useAccountDirectory } from '@/features/settings/useAccountLabels';
import { AccountName } from '@/features/settings/AccountName';
import { fmtFullDate, fmtMoneyExact } from '@/lib/format';
import { toLocalTimeInput } from '@/lib/tradeForm';
import { moveCalendarDate } from '@/lib/dateRange';
import { costLabel, shareLabel } from '@/features/kpi/etfCalendar';
import { etfName, etfSummary } from '@/lib/etf';
import { isLegacyPnl } from '@/lib/metrics';
import { InlineDailySummary } from '@/pages/journal/DailySummaryEditor';
import { useUiStore } from '@/store/uiStore';
import type { Trade } from '@/types/trade';
import styles from './SolNotebook.module.css';

interface DayProps {
  date: string;
  hidden: boolean;
  grid: boolean;
  value: number | null;
  trades: Trade[];
  onSelect: (date: string) => void;
  focusFrom?: { trigger: HTMLButtonElement };
}

export const DayLeaf = memo(function DayLeaf({ date, trades, value, onSelect, focusFrom, hidden, grid }: DayProps) {
  const { t, i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  const label = fmtFullDate(date, lang);
  const showCents = useUiStore(s => s.showCents);
  const result = value === null ? null : PORTFOLIO ? costLabel(value, showCents) : fmtMoneyExact(value);
  const dayDescription = hidden || grid || !trades.length ? label :
    `${label} · ${t('kpi.subTrades', { count: trades.length })}`;
  const openDay = useUiStore((s) => s.openDayPage);
  const add = useUiStore((s) => s.openTradeModal);
  const openNote = useUiStore((s) => s.openJournalModal);
  const multi = useUiStore((s) => s.activeAccountIds.length > 1);
  const { names, labels: accounts } = useAccountDirectory();
  const previous = moveCalendarDate(date, 'ArrowLeft');
  const next = moveCalendarDate(date, 'ArrowRight');

  return (
    <section className={styles.day} aria-label={label}>
      <div className={styles.dayHead}>
        <div className={styles.controls}>
          <button type="button" aria-label={t('dayPage.prevDay')} disabled={!previous || previous === date}
            onClick={() => previous && onSelect(previous)}>
            <Icon name="chevronLeft" size={16} />
          </button>
          <button type="button" className={styles.date} data-with-count={!grid || undefined} data-return-focus="overview-day"
            aria-label={t('dayPage.openDayPage')} aria-description={dayDescription} disabled={hidden} onClick={() => openDay(date)}>
            <time dateTime={date}>{date.slice(5, 7)}<span>/</span>{date.slice(-2)}</time>
            {!grid && !hidden && trades.length > 0 && (
              <small aria-hidden="true"><Icon name="trades" size={16} />{trades.length}</small>
            )}
          </button>
          <button type="button" aria-label={t('dayPage.nextDay')} disabled={!next || next === date}
            onClick={() => next && onSelect(next)}>
            <Icon name="chevronRight" size={16} />
          </button>
        </div>
        {!hidden && <div className={grid ? styles.result : 'sr-only'} aria-live="polite" aria-atomic="true">
          <span className="sr-only">{label} · {PORTFOLIO && value !== null ? (lang === 'zh' ? '投入成本' : 'Cost basis') : t(value === null ? 'dayPage.noTrades' : trades.some(isLegacyPnl) ? 'tradeForm.booked' : 'dayDetail.netPnl')}</span>
          {value !== null && result && <data value={value} style={{ '--length': result.length } as CSSProperties}>{result}</data>}
        </div>}
        {!hidden && <button type="button" className={styles.add} aria-label={t(PORTFOLIO ? 'portfolio.previewOn' : 'dayPage.addTrade', { date: label })} onClick={() => add(null, date)}>
          <Icon name={PORTFOLIO ? 'calculate' : 'plus'} size={24} />
        </button>}
      </div>
      <div className={styles.notes} hidden={hidden}>
        <InlineDailySummary compact date={date} focusFrom={focusFrom} />
      </div>
      {!hidden && trades.length > 0 && (
        <ul key={date} className={styles.trades} aria-label={t('dayPage.tradesHeading')}>
          {trades.map((trade) => {
            const long = trade.side === 'Long';
            const account = multi ? accounts.get(trade.accountId) ?? '—' : null;
            if (PORTFOLIO) {
              const { cost } = etfSummary([trade]);
              const amount = costLabel(cost, showCents);
              const quantity = shareLabel(trade.qty, lang === 'zh');
              return <li key={trade.id}>
                <button type="button" data-return-focus={`overview-${trade.id}`}
                  aria-label={t('journal.openTradeNote', { sym: trade.sym })}
                  aria-description={[account, etfName(trade.sym, lang), quantity, amount].filter(Boolean).join(' · ')}
                  onClick={() => openNote(trade, 'notes')}>
                  <Icon name="notebook" size={17} />
                  <span className={styles.instrument}>
                    <strong>{trade.sym}</strong>
                    <small>{account ? <AccountName entry={names.get(trade.accountId)} /> : etfName(trade.sym, lang)}</small>
                  </span>
                  <span className={styles.qty}>{quantity}</span>
                  <data value={cost} style={{ '--length': amount.length } as CSSProperties}>{amount}</data>
                </button>
              </li>;
            }
            const close = toLocalTimeInput(trade.closedAt);
            const amount = fmtMoneyExact(trade.pnl);
            return (
              <li key={trade.id}>
                <button type="button" data-return-focus={`overview-${trade.id}`}
                  aria-label={t('journal.openTradeNote', { sym: trade.sym })}
                  aria-description={[account, t(long ? 'side.long' : 'side.short'), close, `×${trade.qty}`, amount].filter(Boolean).join(' · ')}
                  onClick={() => openNote(trade, 'notes')}>
                  <span className={styles.side} data-hint={t(long ? 'tradelog.filterLong' : 'tradelog.filterShort')}><Icon name={long ? 'arrowUpRight' : 'arrowDownRight'} /></span>
                  <span className={styles.instrument}>
                    <strong>{trade.sym}</strong>
                    {account && <small><AccountName entry={names.get(trade.accountId)} /></small>}
                  </span>
                  <span className={styles.qty}>× {trade.qty}</span>
                  <time dateTime={trade.closedAt ?? undefined}>{close || '—'}</time>
                  <data value={trade.pnl} data-wide={amount.length > 12 || undefined}
                    style={{ '--length': amount.length } as CSSProperties}>{amount}</data>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
});
