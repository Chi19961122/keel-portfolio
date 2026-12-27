import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/Icon/Icon';
import type { AccountStage, AccountStatus } from '@/types/trade';
import styles from './AccountBadge.module.css';

type Mark = AccountStage | AccountStatus;

const marks: Record<Mark, IconName> = {
  Evaluation: 'target', Funded: 'wallet', Active: 'pulse', Passed: 'checkCircle', Blown: 'circleX', Closed: 'lock',
};

/** 帳戶選單、設定和編輯器共用圖形，避免只靠紅綠辨識。 */
export function AccountBadge({ value, plain = false }: { value: Mark; plain?: boolean }) {
  const { t } = useTranslation();
  if (plain) return <Icon name={marks[value]} size={20} />;

  const name = value === 'Evaluation' || value === 'Funded'
    ? t(`account.stage.${value}`)
    : t(`account.status.${value}`);
  return (
    <span role="img" aria-label={name} className={styles.badge} data-mark={value}>
      <Icon name={marks[value]} size={17} />
    </span>
  );
}
