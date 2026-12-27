import { useTranslation } from 'react-i18next';
import { ActionButton } from '@/components/Icon/ActionButton';
import { monthKeyFromOffset } from '@/lib/route';
import styles from './MonthNav.module.css';

interface Props {
  monthOffset: number;
  onChange: (offset: number) => void;
}

/** 箭頭逐月切換。上方的月份名稱可以直接指定年月。 */
export function MonthNav({ monthOffset, onChange }: Props) {
  const { t } = useTranslation();
  const month = monthKeyFromOffset(monthOffset);
  return (
    <div className={styles.nav}>
      {monthOffset !== 0 && <ActionButton icon="target" label={t('calendar.today')} onClick={() => onChange(0)} />}
      <ActionButton icon="chevronLeft" label={t('calendar.prevMonth')} tone="soft"
        disabled={month === '1000-01'} onClick={() => onChange(monthOffset - 1)} />
      <ActionButton icon="chevronRight" label={t('calendar.nextMonth')} tone="soft"
        disabled={month === '9999-12'} onClick={() => onChange(monthOffset + 1)} />
    </div>
  );
}
