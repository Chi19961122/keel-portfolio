import { useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { ActionButton } from '@/components/Icon/ActionButton';
import { Icon } from '@/components/Icon/Icon';
import { useDialogFocus } from '@/components/Modal/useDialogFocus';
import { useFloatingOutsideClick } from '@/lib/useFloatingOutsideClick';
import { useFloatingPosition } from '@/lib/useFloatingPosition';
import styles from './TimePicker.module.css';

interface Props {
  label: string;
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  children: ReactNode;
}

/** 鍵盤仍能直接編輯原本的分鐘欄。時鐘、觸控和 Alt + ↓ 都打開同一個選擇器。 */
export function TimePicker({ label, value, onChange, disabled, children }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  const show = () => {
    if (disabled) return;
    trigger.current?.focus({ preventScroll: true });
    setOpen(true);
  };
  return (
    <div className={styles.field} ref={root} data-dropdown-root="true" data-time-field
      onKeyDown={event => {
        if (open || event.nativeEvent.isComposing) return;
        if ((event.altKey && event.key === 'ArrowDown') || event.key === 'F4') {
          event.preventDefault();
          show();
        }
      }}>
      {children}
      <button ref={trigger} className={styles.clock} type="button" aria-label={label}
        aria-description={value || undefined} aria-haspopup="dialog" aria-expanded={open}
        aria-controls={open ? id : undefined} disabled={disabled}
        onClick={() => open ? setOpen(false) : show()}>
        <Icon name="clock" size={17} />
      </button>
      {open && !disabled && (
        <TimePanel id={id} label={label} value={value} anchor={root} onClose={() => setOpen(false)}
          apply={next => {
            const input = root.current?.querySelector('input');
            // 未填完的原生時間也可能讀回空字串。明確清除時同步重設它的 badInput。
            if (!next && input?.validity.badInput) input.value = '';
            onChange(next);
            setOpen(false);
          }} />
      )}
    </div>
  );
}

const digits = (n: number | null) => n == null ? '––' : String(n).padStart(2, '0');

interface PanelProps {
  id: string;
  label: string;
  value: string;
  anchor: RefObject<HTMLDivElement>;
  onClose: () => void;
  apply: (value: string) => void;
}

function TimePanel({ id, label, value, anchor, onClose, apply }: PanelProps) {
  const { t } = useTranslation();
  const [hour, setHour] = useState<number | null>(() => value ? Number(value.slice(0, 2)) : null);
  const [minute, setMinute] = useState<number | null>(() => value ? Number(value.slice(3, 5)) : null);
  const minuteFirst = useRef(false);
  const hours = useRef<HTMLDivElement>(null);
  const minutes = useRef<HTMLDivElement>(null);
  const pos = useFloatingPosition(anchor, true, 292, 218);
  const panel = useDialogFocus(!!pos, onClose);
  useFloatingOutsideClick([anchor, panel], true, onClose);
  if (!pos) return null;
  const display = digits(hour) + ':' + digits(minute);
  const complete = hour != null && minute != null;
  const move = (ref: RefObject<HTMLDivElement>) => ref.current?.focus({ preventScroll: true });
  return createPortal(
    <div role="dialog" id={id} ref={panel} aria-label={label} tabIndex={-1} className={styles.panel}
      style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: pos.width, maxHeight: pos.maxHeight }}>
      <div className={styles.head}>
        <ActionButton icon="reset" label={t('tradeForm.clearTime')} onClick={() => apply('')} />
        <span aria-live="polite">{display}</span>
        <ActionButton icon="close" label={t('common.cancel')} onClick={onClose} />
      </div>
      <div className={styles.columns}>
        <TimeColumn label={t('tradeForm.hours')} count={24} list={hours} selected={hour}
          change={setHour} switchColumn={() => move(minutes)}
          pick={n => {
            if (minuteFirst.current && minute != null) apply(digits(n) + ':' + digits(minute));
            else { setHour(n); move(minutes); }
          }} />
        <TimeColumn label={t('tradeForm.minutes')} count={60} list={minutes} selected={minute}
          change={setMinute} switchColumn={() => move(hours)}
          pick={n => {
            if (hour != null) apply(digits(hour) + ':' + digits(n));
            else { minuteFirst.current = true; setMinute(n); move(hours); }
          }} />
      </div>
      <div className={styles.foot}>
        <ActionButton icon="target" label={t('tradeForm.now')} onClick={() => {
          const now = new Date();
          apply(digits(now.getHours()) + ':' + digits(now.getMinutes()));
        }} />
        <ActionButton icon="check" tone="primary" label={t('tradelog.done')} disabled={!complete}
          onClick={() => { if (complete) apply(display); }} />
      </div>
    </div>,
    document.body,
  );
}

interface ColumnProps {
  label: string;
  count: 24 | 60;
  list: RefObject<HTMLDivElement>;
  selected: number | null;
  change: (n: number) => void;
  pick: (n: number) => void;
  switchColumn: () => void;
}

function TimeColumn({ label, count, list, selected, change, pick, switchColumn }: ColumnProps) {
  const id = useId();
  const cursor = selected ?? 0;
  useLayoutEffect(() => {
    const el = list.current;
    const row = el?.children[cursor];
    if (!el || !(row instanceof HTMLElement)) return;
    if (row.offsetTop < el.scrollTop || row.offsetTop + row.offsetHeight > el.scrollTop + el.clientHeight) {
      const visible = Math.floor(el.clientHeight / row.offsetHeight);
      el.scrollTo({ top: row.offsetTop - Math.floor(visible / 2) * row.offsetHeight });
    }
  }, [cursor, list]);
  return (
    <div role="listbox" ref={list} aria-label={label} data-hint={label} className={styles.column} tabIndex={0}
      data-initial-focus={count === 24 || undefined} aria-activedescendant={id + '-' + cursor}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
        const steps: Record<string, number> = {
          ArrowUp: -1, ArrowDown: 1, PageUp: -5, PageDown: 5, Home: -count, End: count,
        };
        if (event.key === 'Enter' || event.key === ' ') pick(cursor);
        else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') switchColumn();
        else if (Object.hasOwn(steps, event.key)) change(Math.max(0, Math.min(count - 1, cursor + steps[event.key])));
        else return;
        event.preventDefault();
      }}>
      {Array.from({ length: count }, (_, n) => (
        <div key={n} id={id + '-' + n} role="option" aria-selected={n === selected}
          data-current={n === cursor || undefined} onMouseDown={e => e.preventDefault()} onClick={() => pick(n)}>
          {digits(n)}
        </div>
      ))}
    </div>
  );
}
