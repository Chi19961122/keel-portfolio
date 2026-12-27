import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import styles from './PerformanceNotes.module.css';

interface Props {
  legacyCount: number;
  estimated?: boolean;
  breakEvenCount?: number;
}

/** 提醒與影響筆數常駐數字旁，計算細節原位展開，避免捲回頁首。 */
export function PerformanceNotes({ legacyCount, estimated, breakEvenCount = 0 }: Props) {
  const { t } = useTranslation();
  if (!legacyCount && !estimated && !breakEvenCount) return null;
  return (
    <div className={styles.notes} role="note">
      <details>
        <summary>
          {legacyCount > 0 && (
            <span><Icon name="warning" size={16} />{t('kpi.unknownFees', { count: legacyCount })}</span>
          )}
          {estimated && <span><Icon name="history" size={16} />{t('kpi.orderNotice')}</span>}
          {breakEvenCount > 0 && (
            <span><Icon name="minus" size={16} />{t('kpi.flatCount', { count: breakEvenCount })}</span>
          )}
          <Icon name="chevronDown" size={14} />
        </summary>
        {legacyCount > 0 && <p>{t('kpi.historical', { count: legacyCount })}</p>}
        {estimated && <p>{t('kpi.estimatedOrder')}</p>}
        {breakEvenCount > 0 && <p>{t('kpi.breakEven', { count: breakEvenCount })}</p>}
      </details>
    </div>
  );
}
