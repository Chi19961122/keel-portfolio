import { useTranslation } from 'react-i18next';
import { FoldScale } from '@/components/SolDial/FoldScale';
import type { summarizeOutcomes } from '@/lib/outcomes';
import styles from './TradeLog.module.css';

const options = [
  { key: 'win', count: 'winsCount' },
  { key: 'flat', count: 'breakEvenCount' },
  { key: 'loss', count: 'lossesCount' },
] as const;
export type ResultFilter = 'all' | (typeof options)[number]['key'];

interface Props {
  stats: ReturnType<typeof summarizeOutcomes>;
  value: ResultFilter;
  change: (value: ResultFilter) => void;
}

/** 數量跟隨其他條件。選取虧損後仍能在同一位置對照並切換獲利與持平。 */
export function OutcomeSwitch({ stats, value, change }: Props) {
  const { t } = useTranslation();
  return (
    <div className={styles.outcomes} role="group" aria-label={t('tradelog.resultFilter')}>
      {options.map(({ key, count }) => (
        <button type="button" key={key} aria-pressed={key === value}
          disabled={!stats[count] && value !== key} aria-label={t(`tradelog.result.${key}`)}
          aria-description={t('tradelog.countTrades', { count: stats[count] })}
          onClick={() => change(key === value ? 'all' : key)}>
          <span aria-hidden="true"><b>{t(`tradelog.resultShort.${key}`)}</b>{stats[count]}</span>
          <FoldScale value={stats[count]} maximum={stats.tradesCount} active={key === value} />
        </button>
      ))}
    </div>
  );
}
