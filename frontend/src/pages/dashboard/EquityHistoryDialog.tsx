import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/Modal/Modal';
import { CumulativeTrade } from '@/features/kpi/CumulativeTrade';
import { PerformanceNotes } from '@/features/kpi/PerformanceNotes';
import { useAccountDirectory } from '@/features/settings/useAccountLabels';
import { useTradePage } from '@/features/trades/useTradePage';
import { fmtMoneyExact } from '@/lib/format';
import type { EquityPoint, Kpis } from '@/lib/metrics';
import { pnlColor } from '@/lib/outcomes';
import { useUiStore } from '@/store/uiStore';
import styles from './EquityHistoryDialog.module.css';

interface Props {
  points: EquityPoint[];
  kpis: Kpis;
  onClose: () => void;
}

export function EquityHistoryDialog({ points, kpis, onClose }: Props) {
  const { t } = useTranslation();
  const { names: accounts } = useAccountDirectory();
  const openDayPage = useUiStore((s) => s.openDayPage);
  const { start, end, pager } = useTradePage(kpis.tradesCount);
  const title = t('dashboard.equityHistory');
  const visit = (date: string) => {
    onClose();
    openDayPage(date);
  };

  return (
    <Modal open width={620} onClose={onClose} title={title} footer={pager} stickyFooter
      subtitle={<><output className={styles.total} style={{ color: pnlColor(kpis.netPnl) }}>
        {fmtMoneyExact(kpis.netPnl)}
      </output>{' · '}{t('kpi.subTrades', { count: kpis.tradesCount })}</>}>
      <div key={start} className={styles.scroll} tabIndex={0} role="region" aria-label={title}>
        <p className={styles.caption}>{t('dashboard.equityBasis')}</p>
        <PerformanceNotes estimated={kpis.orderEstimated} legacyCount={kpis.legacyPnlCount} />
        <ol start={start + 1} className={styles.list} aria-label={title}>
          {points.slice(start + 1, end + 1).map(({ i, trade, value }) => trade && (
            <li key={trade.id} aria-posinset={i} aria-setsize={kpis.tradesCount}>
              <CumulativeTrade trade={trade} account={accounts.get(trade.accountId)} index={i}
                amount={value} label={t('dashboard.cumulativePnl')} onOpenDay={visit} />
            </li>
          ))}
        </ol>
      </div>
    </Modal>
  );
}
