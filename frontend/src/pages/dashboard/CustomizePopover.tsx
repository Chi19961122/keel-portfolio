import { PORTFOLIO } from '@/lib/apiConfig';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MobileSheet } from '@/components/MobileSheet/MobileSheet';
import { ActionButton } from '@/components/Icon/ActionButton';
import { CentsSwitch, MetricSwitch } from '@/features/kpi/MetricSwitch';
import { useOutsideClick } from '@/lib/useOutsideClick';
import { useUiStore, type KpiVisibility } from '@/store/uiStore';
import styles from './CustomizePopover.module.css';

/** KPI 開關分兩組（常用／進階），避免 9 項攤平；非自明指標（進階組部分項目）附一句說明。 */
const KPI_GROUPS: { labelKey: string; keys: (keyof KpiVisibility)[] }[] = [
  { labelKey: 'dashboard.customizeCore', keys: ['netpnl', 'winrate', 'pf', 'avgwl', 'maxdd'] },
  { labelKey: 'dashboard.customizeAdvanced', keys: ['balance', 'expectancy', 'streak', 'netCashflow'] },
];

/** 有一句說明文字的 KPI（i18n key：kpi.<key>Desc）。 */
const KPI_DESC_KEYS = new Set<keyof KpiVisibility>(['expectancy', 'streak', 'netCashflow']);

export function CustomizePopover({ legacy = false, mobile = false, investmentCards }: {
  legacy?: boolean;
  mobile?: boolean;
  investmentCards?: { key: keyof KpiVisibility; label: string }[];
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const kpiVisible = useUiStore((s) => s.kpiVisible);
  const toggleKpi = useUiStore((s) => s.toggleKpi);
  const ref = useOutsideClick<HTMLDivElement>(open && !mobile, () => setOpen(false));

  const list = (
    <div id={id} className={mobile ? styles.sheetList : styles.popover} role="group" aria-label={t('dashboard.customize')}>
      <div className={styles.group}><CentsSwitch /></div>
      {investmentCards ? <div className={styles.group}>
        {investmentCards.map(({ key, label }) => (
          <MetricSwitch key={key} checked={kpiVisible[key]} onChange={() => toggleKpi(key)} label={label} />
        ))}
      </div> : KPI_GROUPS.map((group) => (
        <div key={group.labelKey} className={styles.group}>
          <div className={styles.groupLabel}>{t(group.labelKey)}</div>
          {group.keys.filter(key => !PORTFOLIO || key !== 'netCashflow').map((key) => (
            <MetricSwitch key={key} checked={kpiVisible[key]} onChange={() => toggleKpi(key)}
              label={key === 'netpnl' && legacy ? t('tradeForm.booked') : t(`kpi.${key}`)}
              description={KPI_DESC_KEYS.has(key) ? t(`kpi.${key}Desc`) : undefined} />
          ))}
        </div>
      ))}
    </div>
  );

  return (
    <div className={styles.root} ref={ref} data-dropdown-root="true"
      onBlur={(e) => { if (!mobile && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
      onKeyDown={(e) => {
        if (mobile || e.key !== 'Escape' || !open) return;
        e.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }}>
      <ActionButton ref={trigger} icon="sliders" tone="soft" label={t('dashboard.customize')}
        aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((o) => !o)} />
      {mobile ? (
        <MobileSheet open={open} title={t('dashboard.customize')} onClose={() => setOpen(false)}>
          {list}
        </MobileSheet>
      ) : open && list}
    </div>
  );
}
