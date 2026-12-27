import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MonthChoices } from '@/components/DatePopover/MonthChoices';
import { ActionButton } from '@/components/Icon/ActionButton';
import { parseISODate } from '@/lib/today';
import type { Trade } from '@/types/trade';
import styles from './TradingMonths.module.css';

interface Props {
  trades: Trade[];
  latest: Date;
  jump: (date: Date) => void;
}

/** 期間沒有資料時提供其他可查的月份，不把這些月份的數字混入目前的績效。 */
export function TradingMonths({ trades, latest, jump }: Props) {
  const { t } = useTranslation();
  const [chosenYear, setYear] = useState<number | null>(null);
  const { months, years } = useMemo(() => {
    const months = new Set(trades.map(trade => trade.date.slice(0, 7)));
    const years = [...new Set(Array.from(months, key => Number(key.slice(0, 4))))].sort((a, b) => a - b);
    return { months, years };
  }, [trades]);
  const year = chosenYear != null && years.includes(chosenYear) ? chosenYear : latest.getFullYear();
  const index = years.indexOf(year);

  return (
    <section className={styles.card} aria-label={t('dashboard.equityCurve')}>
      <h2>{t('dashboard.tradingMonths')}</h2>
      <div className={styles.picker}>
        <div className={styles.year}>
          <ActionButton icon="chevronLeft" label={t('sol.prevYear')} disabled={index <= 0}
            onClick={() => setYear(years[index - 1])} />
          <span aria-live="polite">{year}</span>
          <ActionButton icon="chevronRight" label={t('sol.nextYear')} disabled={index >= years.length - 1}
            onClick={() => setYear(years[index + 1])} />
        </div>
        <div className={styles.months} role="group" aria-label={t('dashboard.tradingMonths')}>
          <MonthChoices year={year} enabled={months} onPick={key => jump(parseISODate(key + '-01'))} />
        </div>
      </div>
    </section>
  );
}
