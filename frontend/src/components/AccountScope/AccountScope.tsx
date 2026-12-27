import { StatMark } from '@/components/StatMark/StatMark';
import { useTranslation } from 'react-i18next';
import { toMetricsLang } from '@/i18n';
import { buildAccountOptions } from '@/lib/accountLabel';
import { NAME_TRANSLATIONS, useUiStore } from '@/store/uiStore';
import styles from './AccountScope.module.css';

/** 用目前登入者的帳戶清單解出名稱，多選時可展開核對各平台。 */
export function AccountScope({ label, compact = false }: { label?: string; compact?: boolean }) {
  const { t, i18n } = useTranslation();
  const platforms = useUiStore((s) => s.platforms);
  const ids = useUiStore((s) => s.activeAccountIds);
  const zh = toMetricsLang(i18n.language) === 'zh';
  const selected = buildAccountOptions(platforms, (name) => zh ? NAME_TRANSLATIONS[name] ?? name : name)
    .filter((account) => ids.includes(account.id));
  const title = label ?? t('shell.scope');
  const prefix = compact ? <span className="sr-only">{title} · </span> : `${title} · `;
  if (selected.length < 2) {
    return <span className={styles.scope}>{prefix}{selected[0]?.label ?? t('shell.noScope')}</span>;
  }
  return (
    <details className={styles.scope}>
      <summary>
        {prefix}{compact ? (
          <StatMark icon="wallet" label={`${selected.length} ${t('shell.accountsSelected')}`}>{selected.length}</StatMark>
        ) : <>{selected.length} {t('shell.accountsSelected')}</>}
      </summary>
      <ul>{selected.map(({ id, label }) => <li key={id}>{label}</li>)}</ul>
    </details>
  );
}
