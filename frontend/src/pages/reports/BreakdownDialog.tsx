import { TradeLabel } from '@/features/trades/TradeLabel';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { TradeNoteButton } from '@/features/trades/TradeNoteButton';
import { useTradePage } from '@/features/trades/useTradePage';
import { Modal } from '@/components/Modal/Modal';
import { useInstruments } from '@/features/instruments/useInstruments';
import { useAccountDirectory } from '@/features/settings/useAccountLabels';
import { AccountName } from '@/features/settings/AccountName';
import { fmtMoneyExact } from '@/lib/format';
import { pnlColor } from '@/lib/outcomes';
import { fmtPriceBySymbol } from '@/lib/priceFormat';
import type { TradeGroup } from '@/lib/reports';
import { formatR } from '@/lib/tradeForm';
import { sortTrades } from '@/lib/tradeSort';
import styles from './TradeBreakdowns.module.css';

interface Props {
  label: string;
  group: TradeGroup;
  averageLoss: number | null;
  onClose: () => void;
}

export function BreakdownDialog({ label, group, averageLoss, onClose }: Props) {
  const { t } = useTranslation();
  const { data: instruments } = useInstruments();
  const { names: accounts } = useAccountDirectory();
  const trades = useMemo(() => sortTrades(group.trades, { key: 'date', dir: 'desc' }), [group.trades]);
  const { start, end, pager } = useTradePage(trades.length);
  const count = t('tradelog.countTrades', { count: trades.length });

  return (
    <Modal
      open
      width={620}
      onClose={onClose}
      title={<span className={styles.wrap}>{label}</span>}
      subtitle={<>{count} · <strong style={{ color: pnlColor(group.pnl) }}>{fmtMoneyExact(group.pnl)}</strong></>}
      footer={pager}
    >
      <ul key={start} className={styles.detail} tabIndex={0} aria-label={label}>
        {trades.slice(start, end).map((trade) => {
          const r = formatR(trade.pnl, averageLoss, 2);
          return (
            <li key={trade.id}>
              <div className={styles.wrap}>
                <strong>{trade.sym}</strong> · {t(trade.side === 'Long' ? 'side.long' : 'side.short')} × {trade.qty}
                <div>{trade.date} · <AccountName entry={accounts.get(trade.accountId)} /></div>
                <span>{fmtPriceBySymbol(trade.entry, trade.sym, instruments)} → {fmtPriceBySymbol(trade.exit, trade.sym, instruments)}</span>
                {trade.tags.length > 0 && <div className={styles.labels}>
                  {[...new Set(trade.tags)].map(id => <TradeLabel key={id} id={id} />)}
                </div>}
              </div>
              <div className={styles.figures}>
                <strong style={{ color: pnlColor(trade.pnl) }}>{fmtMoneyExact(trade.pnl)}</strong>
                <div>{r}</div>
              </div>
              <TradeNoteButton trade={trade} account={accounts.get(trade.accountId)?.full} />
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
