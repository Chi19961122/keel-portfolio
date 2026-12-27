import { MonthChoices } from '@/components/DatePopover/MonthChoices';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import { Modal } from '@/components/Modal/Modal';
import { toMetricsLang } from '@/i18n';
import { fmtMonthYear } from '@/lib/format';
import { monthOffsetFromKey } from '@/lib/route';
import { useLocalDate } from '@/lib/useLocalDate';
import { useUiStore } from '@/store/uiStore';
import styles from './OverviewMonth.module.css';

export function OverviewMonth({ date }: { date: string }) {
  const { t } = useTranslation();
  const today = useLocalDate();
  // 和日輪、完整月曆、瀏覽器導覽共用同一個絕對月份。
  const month = date.slice(0, 7);
  const setMonth = useUiStore((s) => s.setMonthOffset);
  const select = useUiStore((s) => s.selectOverviewDate);
  const grid = useUiStore((s) => s.overviewGrid);
  const layout = useUiStore((s) => s.setOverviewGrid);
  const turn = (delta: number) => setMonth(monthOffsetFromKey(month) + delta);
  const reset = () => select(today);
  return (
    <div className={styles.period}>
      <button type="button" aria-label={t('calendar.today')} className={styles.today}
        disabled={today === date} onClick={reset}>
        <Icon name="target" size={17} />
      </button>
      <button type="button" aria-label={t('calendar.prevMonth')} onClick={() => turn(-1)} disabled={month === '1000-01'}>
        <Icon name="chevronLeft" size={17} />
      </button>
      <ChooseMonth month={month} reset={reset} />
      <button type="button" aria-label={t('calendar.nextMonth')} onClick={() => turn(1)} disabled={month === '9999-12'}>
        <Icon name="chevronRight" size={17} />
      </button>
      <button type="button" aria-label={t(grid ? 'sol.dial' : 'sol.grid')} onClick={() => layout(!grid)}>
        <Icon name={grid ? 'dial' : 'grid'} size={19} />
      </button>
    </div>
  );
}

/** 日期標題本身就能跨年、跨月跳轉。開關視窗不改變正在瀏覽的日期。 */
export function ChooseMonth({ month, label, reset, onPick }: {
  month: string;
  label?: string;
  reset: () => void;
  /** 筆記的翻月只改變側欄，保留總覽與日曆選取。 */
  onPick?: (month: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const setMonth = useUiStore((s) => s.setMonthOffset);
  const [year, setYear] = useState<number | null>(null);
  const activeYear = year ?? Number(month.slice(0, 4));
  const lang = toMetricsLang(i18n.language);
  const title = fmtMonthYear(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, lang);
  return (
    <>
      <button type="button" className={label ? styles.caption : styles.month} aria-label={t('sol.period')} aria-description={title}
        aria-haspopup="dialog" aria-expanded={year !== null} onClick={() => setYear(activeYear)}>
        {label ? <><time dateTime={month} aria-live="polite">{label}</time><Icon name="chevronDown" size={13} /></> : (
          <time dateTime={month} aria-live="polite">{month.slice(0, 4)}<span>/</span><b>{month.slice(5)}</b></time>
        )}
      </button>
      <Modal open={year !== null} onClose={() => setYear(null)} width={370} title={t('sol.period')}>
        <div className={styles.years}>
          <button type="button" disabled={activeYear <= 1000} onClick={() => setYear(activeYear - 1)} aria-label={t('sol.prevYear')}>
            <Icon name="chevronLeft" />
          </button>
          <strong aria-live="polite">{activeYear}</strong>
          <button type="button" disabled={activeYear >= 9999} onClick={() => setYear(activeYear + 1)} aria-label={t('sol.nextYear')}>
            <Icon name="chevronRight" />
          </button>
        </div>
        <div className={styles.months}>
          <MonthChoices year={activeYear} month={month} onPick={key => {
            if (onPick) onPick(key);
            else setMonth(monthOffsetFromKey(key));
            setYear(null);
          }} />
        </div>
        <button type="button" className={styles.jump} onClick={() => { reset(); setYear(null); }} aria-label={t('calendar.today')}>
          <Icon name="target" size={20} />
        </button>
      </Modal>
    </>
  );
}
