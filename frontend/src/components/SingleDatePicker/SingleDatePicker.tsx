import { Icon } from '@/components/Icon/Icon';
import { ActionButton } from '@/components/Icon/ActionButton';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DatePopover } from '@/components/DatePopover/DatePopover';
import { toMetricsLang } from '@/i18n';
import { fmtFullDate } from '@/lib/format';
import { todayISO } from '@/lib/today';
import styles from './SingleDatePicker.module.css';

interface Props {
  value: string;
  onChange: (iso: string) => void;
  triggerClassName?: string;
  placeholder: string;
  clearable?: boolean;
}

export function SingleDatePicker({ value, onChange, triggerClassName, placeholder, clearable }: Props) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const label = value ? fmtFullDate(value, toMetricsLang(i18n.language)) : '';
  const pickDay = (iso: string) => {
    onChange(iso);
    setOpen(false);
  };

  return (
    <div className={styles.root} ref={rootRef} data-dropdown-root="true">
      <button
        type="button"
        className={`${styles.trigger} ${triggerClassName ?? ''}`}
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          setOpen(!open);
        }}
        aria-label={label ? `${placeholder} · ${label}` : placeholder}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
      >
        {clearable && <Icon name="calendar" size={17} />}
        {label ? <span>{label}</span> : <span className={styles.placeholder}>{clearable ? '—' : placeholder}</span>}
        {clearable && <Icon name="chevronDown" size={15} className={styles.chevron} />}
      </button>
      {open && (
        <DatePopover
          id={id}
          label={placeholder}
          triggerRef={rootRef}
          from={value}
          onPick={pickDay}
          onClose={() => setOpen(false)}
        >
          {clearable && (
            <ActionButton icon="reset" label={t('tradelog.clearDate')} disabled={!value} onClick={() => pickDay('')} />
          )}
          <ActionButton icon="close" label={t('tradeForm.cancel')} onClick={() => setOpen(false)} />
          <ActionButton icon="target" tone="soft" label={t('tradelog.q_today')} onClick={() => pickDay(todayISO())} />
        </DatePopover>
      )}
    </div>
  );
}
