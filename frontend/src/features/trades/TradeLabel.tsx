import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import { strategyLabel, tradeGroup, tradeGroups } from '@/lib/strategy';
import styles from './TradeLabel.module.css';

interface Props {
  id: string;
  className?: string;
  showStrategyIcon?: boolean;
  children?: ReactNode;
}

/** 用圖形區別來源、事件與策略。自訂名稱及搜尋命中的標記沿用原文。 */
export function TradeLabel({ id, className, showStrategyIcon, children }: Props) {
  const { t } = useTranslation();
  const group = tradeGroups[tradeGroup(id)];
  const icon = group.icon !== 'tags' || showStrategyIcon;
  return (
    <span className={className} data-hint={t(group.title)}>
      {icon && <span role="img" aria-label={t(group.title)} className={styles.icon}>
        <Icon name={group.icon} size={13} />
      </span>}
      {children ?? strategyLabel(id, t)}
    </span>
  );
}
