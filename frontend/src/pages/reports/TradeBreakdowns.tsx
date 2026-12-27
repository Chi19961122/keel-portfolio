import { FoldScale } from '@/components/SolDial/FoldScale';
import { StatMark } from '@/components/StatMark/StatMark';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionButton } from '@/components/Icon/ActionButton';
import { Icon } from '@/components/Icon/Icon';
import { useAverageLoss } from '@/features/trades/useAverageLoss';
import { fmtMoneyExact } from '@/lib/format';
import { pnlColor, summarizeOutcomes } from '@/lib/outcomes';
import { buildRDistribution, buildSymbolPnl, type TradeGroup } from '@/lib/reports';
import type { Trade } from '@/types/trade';
import { BreakdownDialog } from './BreakdownDialog';
import styles from './TradeBreakdowns.module.css';

const INITIAL_SYMBOLS = 8;

interface Selection {
  label: string;
  group: TradeGroup;
  averageLoss: number | null;
}

export function TradeBreakdowns({ trades }: { trades: Trade[] }) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const loss = useAverageLoss();
  const averageLoss = loss.isError || loss.isPaused ? null : loss.data?.averageLoss ?? null;
  const symbols = useMemo(() => buildSymbolPnl(trades), [trades]);
  const buckets = useMemo(() => buildRDistribution(trades, averageLoss), [trades, averageLoss]);
  const rest = symbols.slice(INITIAL_SYMBOLS);
  const peak = Math.max(...buckets.map((b) => b.trades.length));
  const total = useMemo(() => summarizeOutcomes(trades).netPnl, [trades]);
  const count = t('tradelog.countTrades', { count: trades.length });

  // 點開後保留當下的交易與分母，背景重新整理不會讓明細忽然換組。
  const show = (label: string, group: TradeGroup) => setSelection({ label, group, averageLoss });

  return (
    <>
      <section className={styles.card} aria-label={t('reports.pnlSymbol')}>
        <header className={styles.header}>
          <h3 aria-label={t('reports.pnlSymbol')}><Icon name="candle" />{t('reports.shortSymbol')}</h3>
          <StatMark icon="trades" label={count}>{trades.length}</StatMark>
          <strong style={{ color: pnlColor(total) }}>{fmtMoneyExact(total)}</strong>
        </header>
        <span className="sr-only">{t('reports.symbolOrder')}</span>
        <ColumnHead />
        {(expanded ? symbols : symbols.slice(0, INITIAL_SYMBOLS)).map((group) => (
          <BreakdownRow
            key={group.sym}
            label={group.sym}
            group={group}
            ratio={symbols[0]?.pnl ? Math.abs(group.pnl / symbols[0].pnl) : 0}
            onShow={show}
          />
        ))}
        {rest.length > 0 && (
          <button type="button" className={styles.toggle} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
            aria-label={expanded ? t('reports.lessSymbols', { n: INITIAL_SYMBOLS }) : t('reports.moreSymbols', {
              total: symbols.length, rest: rest.length, amount: fmtMoneyExact(summarizeOutcomes(rest).netPnl),
            })}>
            <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={18} />
            {expanded ? symbols.length : `+${rest.length} · ${fmtMoneyExact(summarizeOutcomes(rest).netPnl)}`}
          </button>
        )}
      </section>
      <section className={`${styles.card} ${styles.buckets}`} aria-label={t('reports.rDistribution')}>
        <header className={styles.header}>
          <h3 aria-label={t('reports.rDistribution')}><Icon name="chart" />R {t('reports.shortR')}</h3>
          {averageLoss != null && <StatMark icon="trades" label={count}>{trades.length}</StatMark>}
        </header>
        {loss.isPaused ? (
          <div className={styles.message} role="status">{t('state.source_paused', { names: t('state.averageLoss') })}</div>
        ) : loss.isError ? (
          <div className={styles.message} role="alert">
            {t('reports.rFailure')}
            <ActionButton label={t('state.retry')} icon="retry" onClick={() => void loss.refetch()} />
          </div>
        ) : loss.isLoading ? (
          <div className={styles.message} role="status">{t('state.loading')}</div>
        ) : averageLoss == null ? (
          <div className={styles.message}>{t('reports.rNone')}</div>
        ) : (
          <>
            <details className={styles.note}>
              <summary data-hint={t('state.averageLoss')} aria-description={t('state.averageLoss')}>1R ≈ {fmtMoneyExact(averageLoss).replace(/^\+/, '')}<Icon name="chevronDown" size={15} /></summary>
              {t('reports.rBasis', { amount: fmtMoneyExact(averageLoss).replace(/^\+/, '') })}
            </details>
            <ColumnHead distribution />
            {buckets.map((group) => (
              <BreakdownRow
                key={group.label}
                label={group.label}
                group={group}
                ratio={peak ? group.trades.length / peak : 0}
                onShow={show}
                distribution
              />
            ))}
          </>
        )}
      </section>
      {selection && <BreakdownDialog {...selection} onClose={() => setSelection(null)} />}
    </>
  );
}

function ColumnHead({ distribution = false }: { distribution?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className={styles.columns} aria-hidden="true">
      <span data-hint={t(distribution ? 'reports.rDistribution' : 'tradelog.colSymbol')}>{distribution ? 'R' : <Icon name="candle" size={16} />}</span>
      <span data-hint={t('reports.colTrades')}><Icon name="trades" size={16} /></span>
      <span data-hint={t('tradelog.colPnl')}><Icon name="plusMinus" size={16} /></span>
    </div>
  );
}

interface RowProps {
  label: string;
  group: TradeGroup;
  ratio: number;
  onShow: (label: string, group: TradeGroup) => void;
  distribution?: boolean;
}

function BreakdownRow({ label, group, ratio, onShow, distribution }: RowProps) {
  const { t } = useTranslation();
  const n = group.trades.length;
  const amount = n ? fmtMoneyExact(group.pnl) : '—';
  return (
    <button
      type="button"
      className={styles.row}
      aria-label={`${label} · ${t('tradelog.countTrades', { count: n })} · ${amount}${n ? ' · ' + t('reports.details') : ''}`}
      disabled={!n}
      onClick={() => onShow(label, group)}
    >
      <span className={distribution ? styles.range : styles.symbol}>{label}</span>
      <span className={styles.track} aria-hidden="true">
        <FoldScale value={ratio} maximum={1} />
      </span>
      <span>{n}</span>
      <strong style={{ color: n ? pnlColor(group.pnl) : undefined }}>{amount}</strong>
      {n > 0 && <Icon name="chevronRight" size={13} />}
    </button>
  );
}
