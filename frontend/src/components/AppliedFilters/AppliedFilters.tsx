import { useTranslation } from 'react-i18next';
import type { RefObject } from 'react';
import { Icon, type IconName } from '@/components/Icon/Icon';
import styles from './AppliedFilters.module.css';

export interface AppliedFilter {
  field: string;
  value: string;
  icon: IconName;
  clear: () => void;
}

/** 收合工具列後仍可單獨撤銷。刪除前先把鍵盤焦點移到下一項、上一項或篩選按鈕。 */
export function AppliedFilters({ filters, label, trigger }: {
  filters: AppliedFilter[];
  label: string;
  trigger: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useTranslation();
  if (!filters.length) return null;
  return (
    <div className={styles.applied} role="group" aria-label={label}>
      {filters.map(({ field, value, icon, clear }) => (
        <button type="button" key={field} aria-label={t('common.clearCondition', { field, value })}
          onClick={({ currentTarget }) => {
            const next = currentTarget.nextElementSibling ?? currentTarget.previousElementSibling;
            (next instanceof HTMLButtonElement ? next : trigger.current)?.focus();
            clear();
          }}>
          <Icon name={icon} size={16} />
          <span>{value}</span>
          <Icon name="close" size={15} />
        </button>
      ))}
    </div>
  );
}
