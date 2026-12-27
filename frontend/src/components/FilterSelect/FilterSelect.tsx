import type { RefObject } from 'react';
import { Dropdown } from '@/components/Dropdown/Dropdown';
import type { IconName } from '@/components/Icon/Icon';
import styles from './FilterSelect.module.css';

interface Props {
  icon: IconName;
  label: string;
  all: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  inputRef?: RefObject<HTMLButtonElement>;
}

/** 清單第一項可個別還原，觸發鈕保留目前的條件及返回焦點。 */
export function FilterSelect({ icon, label, all, value, options, onChange, inputRef }: Props) {
  return (
    <div className={styles.field} data-filter-field={icon}>
      <Dropdown label={label} filterIcon={icon} value={value} triggerRef={inputRef}
        options={[{ value: '', label: all }, ...options]} onChange={onChange} />
    </div>
  );
}
