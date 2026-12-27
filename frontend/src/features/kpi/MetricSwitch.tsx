import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useUiStore } from '@/store/uiStore';
import styles from './MetricSwitch.module.css';

interface Props {
  label: string;
  description?: string;
  checked: boolean;
  onChange: () => void;
  inline?: boolean;
  mark?: string;
}

export function MetricSwitch({ label, description, checked, onChange, inline, mark }: Props) {
  const id = useId();
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label}
      aria-describedby={description ? id : undefined} onClick={onChange}
      className={`${styles.row} ${inline ? styles.inline : ''}`}>
      <span>
        {mark ? <span className="mono">{mark}</span> : label}
        {description && <span id={id} className={styles.description}>{description}</span>}
      </span>
      <span className={styles.track} aria-hidden="true" />
    </button>
  );
}

export function CentsSwitch({ inline = false }: { inline?: boolean }) {
  const { t } = useTranslation();
  const checked = useUiStore((s) => s.showCents);
  const toggle = useUiStore((s) => s.toggleCents);
  return (
    <MetricSwitch label={t('kpi.showCents')} checked={checked} onChange={toggle}
      mark={inline ? '.00' : undefined} description={inline ? undefined : t('kpi.centsDescription')} inline={inline} />
  );
}
