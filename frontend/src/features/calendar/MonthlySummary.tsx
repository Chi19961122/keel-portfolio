import type { CSSProperties } from 'react';
import { SolAmount } from '@/components/SolDial/SolAmount';
import { StatMark } from '@/components/StatMark/StatMark';
import { ActionButton } from '@/components/Icon/ActionButton';
import { useTranslation } from 'react-i18next';
import { toMetricsLang } from '@/i18n';
import { fmtMoneyExact, fmtMonthYear, fmtPct } from '@/lib/format';
import type { MonthSummary } from '@/lib/metrics';
import { useUiStore } from '@/store/uiStore';
import styles from './MonthlySummary.module.css';

interface Props {
  summary: MonthSummary;
  onReview?: () => void;
}

export function MonthlySummary({ summary, onReview }: Props) {
  const { t, i18n } = useTranslation();
  const openMonth = useUiStore((s) => s.openMonthOverview);
  const { month, pnl, tradesCount, tradingDays, wins, hasLegacyPnl } = summary;
  const [year, number] = month.split('-').map(Number);
  const amount = tradesCount ? fmtMoneyExact(pnl) : '—';
  const label = fmtMonthYear(year, number - 1, toMetricsLang(i18n.language));

  return (
    <section className={styles.summary} aria-label={t('calendar.summary')}>
      <div className={styles.amount}>
        <span>{tradesCount ? t(hasLegacyPnl ? 'kpi.recorded' : 'kpi.net') : t('calendar.noData')}</span>
        <div className={styles.number}>
          <strong style={{ '--length': amount.length } as CSSProperties}><SolAmount text={amount} /></strong>
        </div>
      </div>
      <div className={styles.stats}>
        <StatMark icon="trades" label={t('kpi.subTrades', { count: tradesCount })}>{tradesCount}</StatMark>
        <StatMark icon="calendar" label={t('calendar.tradingDays', { count: tradingDays })}>{tradingDays}</StatMark>
        <span><StatMark icon="trophy" label={t('kpi.winrate')} /> {tradesCount ? fmtPct(wins / tradesCount * 100) : '—'}</span>
      </div>
      {tradesCount > 0 && <ActionButton label={t('calendar.reviewMonth', { month: label })} icon="chart" tone="soft"
        onClick={() => { openMonth(month); onReview?.(); }} />}
    </section>
  );
}
