import { Icon } from '@/components/Icon/Icon';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/Modal/Modal';
import { useAccountDirectory } from '@/features/settings/useAccountLabels';
import { fmtMoneyExact } from '@/lib/format';
import { type DrawdownDetails, type Kpis, isLegacyPnl } from '@/lib/metrics';
import { addPnl } from '@/lib/outcomes';
import { useUiStore } from '@/store/uiStore';
import { CumulativeTrade } from './CumulativeTrade';
import { PerformanceNotes } from './PerformanceNotes';
import styles from './DrawdownDialog.module.css';

interface Props {
  details: DrawdownDetails;
  worstDay: Kpis['worstDay'];
  estimated: boolean;
  onClose: () => void;
}

const BATCH_SIZE = 50;

export function DrawdownDialog({ details, worstDay, estimated, onClose }: Props) {
  const { t } = useTranslation();
  const { names: accounts } = useAccountDirectory();
  const openDayPage = useUiStore((s) => s.openDayPage);
  const [limit, setLimit] = useState(BATCH_SIZE);
  const firstAdded = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => { firstAdded.current?.focus(); }, [limit]);
  const { trades, peakTrade, troughTrade } = details;
  const { rows, legacyCount } = useMemo(() => {
    const rows = [];
    let change = 0;
    let legacyCount = 0;
    for (const trade of trades) {
      change = addPnl(change, trade.pnl);
      if (isLegacyPnl(trade)) legacyCount++;
      rows.push({ trade, change });
    }
    return { rows, legacyCount };
  }, [trades]);
  const visit = (date: string) => {
    onClose();
    openDayPage(date);
  };

  return (
    <Modal open width={620} onClose={onClose} title={t('kpi.maxdd')}
      subtitle={<><output className={styles.total}>{fmtMoneyExact(details.amount)}</output>
        {' · '}{t('kpi.subTrades', { count: trades.length })}</>}>
      <dl className={styles.extremes}>
        <div>
          <dt>{t('kpi.peak')}</dt>
          <dd>{fmtMoneyExact(details.peak)}</dd>
          <dd>{peakTrade ? `${peakTrade.date} · ${peakTrade.sym}` : t('kpi.periodStart')}</dd>
        </div>
        <div>
          <dt>{t('kpi.trough')}</dt>
          <dd>{fmtMoneyExact(details.trough)}</dd>
          <dd>{troughTrade.date} · {troughTrade.sym}</dd>
        </div>
      </dl>
      <p className={styles.caption}>{t('kpi.drawdownBasis')}</p>
      <PerformanceNotes estimated={estimated} legacyCount={legacyCount} />
      <ol className={styles.list} aria-label={t('kpi.drawdownTrades')}>
        {rows.slice(0, limit).map(({ trade, change }, index) => (
          <li key={trade.id} tabIndex={-1} ref={index > 0 && index === limit - BATCH_SIZE ? firstAdded : undefined}>
            <CumulativeTrade trade={trade} account={accounts.get(trade.accountId)}
              amount={change} label={t('kpi.fromPeak')} />
          </li>
        ))}
      </ol>
      {rows.length > limit && (
        <button type="button" className={styles.more} aria-label={`${t('kpi.moreTrades')} · ${limit} / ${rows.length}`} onClick={() => setLimit(limit + BATCH_SIZE)}>
          <Icon name="chevronDown" size={17} /> {limit} / {rows.length}
        </button>
      )}
      <div className={styles.links}>
        <button type="button" onClick={() => visit(troughTrade.date)}>
          {t('kpi.troughDay')} · {troughTrade.date} <Icon name="chevronRight" size={14} />
        </button>
        {worstDay && (
          <button type="button" onClick={() => visit(worstDay.date)}>
            {t('reports.worstDay')} · {worstDay.date} <Icon name="chevronRight" size={14} />
          </button>
        )}
      </div>
    </Modal>
  );
}
