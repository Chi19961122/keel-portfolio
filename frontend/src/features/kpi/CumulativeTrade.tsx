import { TradeNoteButton } from '@/features/trades/TradeNoteButton';
import { Icon } from '@/components/Icon/Icon';
import { useTranslation } from 'react-i18next';
import { fmtMoneyExact } from '@/lib/format';
import { pnlColor } from '@/lib/outcomes';
import type { AccountNames } from '@/lib/accountLabel';
import type { Trade } from '@/types/trade';
import styles from './CumulativeTrade.module.css';

interface Props {
  trade: Trade;
  account?: AccountNames;
  amount: number;
  label: string;
}

type DayLink = { index: number; onOpenDay: (date: string) => void }
  | { index?: never; onOpenDay?: never };

/** 同一筆交易可對照期初累計或距離峰值的變化量。 */
export function CumulativeTrade({ trade, account, amount, label, index, onOpenDay }: Props & DayLink) {
  const { t } = useTranslation();
  const identity = (
    <span className={styles.stamp}>
      <span>
        {index != null && <span className={styles.index}>#{index} </span>}
        <strong>{trade.sym}</strong>
      </span>
      <time className={styles.date} dateTime={trade.date}>{trade.date}</time>
    </span>
  );

  return (
    <div className={styles.row}>
      <div className={styles.identity}>
        {onOpenDay ? (
          <button type="button" onClick={() => onOpenDay(trade.date)}
            aria-label={`${t('dayPage.openDayPage')} · #${index} · ${trade.sym} · ${trade.date}`}>
            {identity} <Icon name="chevronRight" size={14} />
          </button>
        ) : identity}
        <div>{account?.short ?? '—'}</div>
      </div>
      <dl className={styles.amounts}>
        <div>
          <dt>{t('kpi.tradePnl')}</dt>
          <dd style={{ color: pnlColor(trade.pnl) }}>{fmtMoneyExact(trade.pnl)}</dd>
        </div>
        <div>
          <dt>{label}</dt>
          <dd>{fmtMoneyExact(amount)}</dd>
        </div>
      </dl>
      <TradeNoteButton trade={trade} account={account?.full} />
    </div>
  );
}
