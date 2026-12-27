import { memo } from 'react';
import { StatMark } from '@/components/StatMark/StatMark';
import { Icon } from '@/components/Icon/Icon';
import { pnlColor } from '@/lib/outcomes';
import { useTranslation } from 'react-i18next';
import type { Trade } from '@/types/trade';
import { fmtMoneyExact, fmtShortDate } from '@/lib/format';
import { toMetricsLang } from '@/i18n';
import { useAverageLoss } from '@/features/trades/useAverageLoss';
import { formatR } from '@/lib/tradeForm';
import { TradeActions } from '@/features/trades/TradeActions';
import { useAccountDirectory } from '@/features/settings/useAccountLabels';
import { AccountName } from '@/features/settings/AccountName';
import { useUiStore } from '@/store/uiStore';
import styles from './RecentTrades.module.css';

export const RecentTrades = memo(function RecentTrades({ trades }: { trades: Trade[] }) {
  const { names, labels: accounts } = useAccountDirectory();
  const multiple = useUiStore((s) => s.activeAccountIds.length > 1);
  const edit = useUiStore((s) => s.openTradeModal);
  const { t, i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  const recent = trades.slice(0, 6);
  // R 值（2026-07 改版：pnl ÷ 使用者全部歷史平均虧損，不隨帳戶/日期篩選變動）。
  const { data: averageLossData } = useAverageLoss();
  const averageLoss = averageLossData?.averageLoss ?? null;

  return (
    <section className={styles.card} data-multiple={multiple} aria-label={t('dashboard.recentTrades')}>
      <div className={styles.title}>{t('dashboard.shortRecent')}</div>
      <div className={styles.range}>
        {recent.length ? (
          <>
            <StatMark icon="infinity" label={t('dashboard.rangeSubtitle.all')} />
            <StatMark icon="trades" label={t('kpi.subTrades', { count: recent.length })}>{recent.length}</StatMark>
            <span className="mono">
              {recent[0].date !== recent[recent.length - 1].date && <>{fmtShortDate(recent[recent.length - 1].date, lang)} – </>}
              {fmtShortDate(recent[0].date, lang)}
            </span>
          </>
        ) : t('dashboard.noRecent')}
      </div>
      {recent.length > 0 && (
        <div className={styles.listHeader} aria-hidden="true">
          <span data-hint={t('tradelog.colSide')}><Icon name="transfer" size={16} /></span>
          <span data-hint={t('tradelog.colSymbol')}><Icon name="candle" size={16} /></span>
          {multiple && <span data-hint={t('tradelog.colAccount')}><Icon name="wallet" size={16} /></span>}
          <span data-hint={t('tradelog.colR')} className={styles.hRight}>{t('tradeCols.r')}</span>
          <span data-hint={t('tradelog.colPnl')} className={styles.hRight}><Icon name="plusMinus" size={16} /></span>
          <span className={styles.hRight}><span className="sr-only">{t('common.actions')}</span></span>
        </div>
      )}
      <ul className={styles.list}>
        {recent.map((tr) => (
          <li key={tr.id} className={styles.row} onClick={() => edit(tr)}>
            <span
              className={styles.badge}
              style={{
                background: tr.side === 'Long' ? 'var(--long-badge-bg)' : 'var(--short-badge-bg)',
                color: tr.side === 'Long' ? 'var(--long-badge-ink)' : 'var(--short-badge-ink)',
              }}
            >
              <Icon name={tr.side === 'Long' ? 'arrowUpRight' : 'arrowDownRight'} size={17} hint={t(tr.side === 'Long' ? 'tradelog.filterLong' : 'tradelog.filterShort')} />
              <span className="sr-only">{t(tr.side === 'Long' ? 'side.long' : 'side.short')}</span>
            </span>
            <div className={styles.mid}>
              <strong>{tr.sym}</strong>
              <span className={styles.date}>{fmtShortDate(tr.date, lang)}</span>
            </div>
            <span className={multiple ? styles.account : 'sr-only'}><AccountName entry={names.get(tr.accountId)} /></span>
            <span className={styles.r} data-hint={t('tradelog.colR')}>{formatR(tr.pnl, averageLoss)}</span>
            <span className={styles.pnl} style={{ color: pnlColor(tr.pnl) }}>
              {fmtMoneyExact(tr.pnl)}
            </span>
            <div className={styles.actions}><TradeActions trade={tr} account={accounts.get(tr.accountId) ?? '—'} /></div>
          </li>
        ))}
      </ul>
    </section>
  );
});
