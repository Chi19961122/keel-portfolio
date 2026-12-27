import { useTranslation } from 'react-i18next';
import { toMetricsLang } from '@/i18n';
import { fmtMonthYear } from '@/lib/format';
import { useLocalDate } from '@/lib/useLocalDate';

interface Props {
  year: number;
  month?: string;
  enabled?: ReadonlySet<string>;
  onPick: (month: string) => void;
}

/** 首頁、日曆、筆記和表單都用相同的年月、當月與選取語意。 */
export function MonthChoices({ year, month, enabled, onPick }: Props) {
  const { i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  const today = useLocalDate();
  return Array.from({ length: 12 }, (_, i) => {
    const value = String(i + 1).padStart(2, '0');
    const key = year + '-' + value;
    return (
      <button type="button" key={value} aria-label={fmtMonthYear(year, i, lang)}
        data-initial-focus={month === key || undefined} aria-pressed={month == null ? undefined : month === key}
        disabled={enabled != null && !enabled.has(key)}
        aria-current={today.startsWith(key) ? 'date' : undefined}
        onClick={() => onPick(key)}>
        {value}
      </button>
    );
  });
}
