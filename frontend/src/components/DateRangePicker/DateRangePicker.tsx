import { ActionButton } from '@/components/Icon/ActionButton';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DatePopover } from '@/components/DatePopover/DatePopover';
import { Icon, type IconName } from '@/components/Icon/Icon';
import { toMetricsLang } from '@/i18n';
import { EMPTY_RANGE, QUICK_RANGES, type DateRange, type DateSelection } from '@/lib/dateRange';
import { fmtFullDate } from '@/lib/format';
import { currentYear } from '@/lib/today';
import styles from './DateRangePicker.module.css';

interface Props {
  value: DateRange;
  onApply: (range: DateRange) => void;
  onClear: () => void;
  triggerIcon?: IconName;
}

export function DateRangePicker({ value, onApply, onClear, triggerIcon = 'calendar' }: Props) {
  const { t, i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<DateRange | null>(null);
  const open = draft !== null;
  const close = () => setDraft(null);
  const pickDay = (day: string) => {
    if (!draft?.from || draft.to) setDraft({ from: day, to: '' });
    else if (day < draft.from) setDraft({ from: day, to: draft.from });
    else setDraft({ from: draft.from, to: day });
  };

  const full = (iso: string) => fmtFullDate(iso, lang);
  const rangeLabel = ({ from, to }: DateRange, format: (iso: string) => string) =>
    from && to && from !== to ? `${format(from)} – ${format(to)}` : format(from || to);
  // 今年可省略年份，跨年或查閱歷史區間時兩端都列出年份。
  const showYear = [value.from, value.to].some((iso) => iso && +iso.substring(0, 4) !== currentYear());
  const compact = (iso: string) => {
    const [year, month, day] = iso.split('-').map(Number);
    return showYear ? `${year}/${month}/${day}` : `${month}/${day}`;
  };
  const active = !!(value.from || value.to);
  const label = t('calendar.dateRange');
  return (
    <div className={styles.root} ref={rootRef} data-dropdown-root="true">
      <button
        type="button"
        className={styles.trigger}
        aria-haspopup="dialog"
        aria-label={active ? `${label} · ${rangeLabel(value, full)}` : label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          setDraft(open ? null : value);
        }}
      >
        <Icon name={triggerIcon} size={20} />
        {active && (
          <span className={styles.hasValue}>
            <time dateTime={value.from || value.to}>{compact(value.from || value.to)}</time>
            {value.from && value.to && value.from !== value.to && <time dateTime={value.to}>{compact(value.to)}</time>}
          </span>
        )}
      </button>

      {draft && (
        <DatePopover
          id={id}
          label={label}
          triggerRef={rootRef}
          from={draft.from}
          to={draft.to}
          onPick={pickDay}
          onClose={close}
          caption={!draft.from ? t('calendar.selectStart') : (
            <>
              <span>{rangeLabel(draft, full)}</span>
              {!draft.to && t('calendar.selectEnd')}
            </>
          )}
        >
          <ActionButton icon="reset" label={t('tradelog.clearDate')} onClick={() => { onClear(); close(); }} />
          <div className={styles.footerRight}>
            <ActionButton icon="close" label={t('tradeForm.cancel')} onClick={close} />
            <ActionButton icon="check" tone="primary" label={t('tradelog.done')} disabled={!draft.from} onClick={() => {
              onApply({ from: draft.from, to: draft.to || draft.from });
              close();
            }} />
          </div>
        </DatePopover>
      )}
    </div>
  );
}

interface QuickRangeProps {
  value: DateSelection;
  onApply: (range: DateSelection) => void;
}

/** 桌面與手機共用同一組切換按鈕。手機縮短文字，仍保留完整的可及名稱。 */
export function QuickRangePills({ value, onApply }: QuickRangeProps) {
  const { t } = useTranslation();
  const all = typeof value !== 'string' && !value.from && !value.to;
  return (
    <div className={styles.quickPills}
      role="group" aria-label={t('calendar.dateRange')}>
      <button type="button" aria-pressed={all} aria-label={t('tradelog.filterAll')} onClick={() => onApply(EMPTY_RANGE)}>
        <Icon name="infinity" />
      </button>
      {QUICK_RANGES.map((key) => (
        <button key={key} type="button" aria-pressed={value === key}
          aria-label={t(`tradelog.q_${key}`)} onClick={() => onApply(key)}>
          {{ today: 'D', week: 'W', month: 'M', quarter: 'Q' }[key]}
        </button>
      ))}
    </div>
  );
}
