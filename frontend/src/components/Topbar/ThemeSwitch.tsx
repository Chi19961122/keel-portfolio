import { useTranslation } from 'react-i18next';
import { useUiStore } from '@/store/uiStore';
import styles from './ThemeSwitch.module.css';

/** 登入前後共用同一個雙色紙輪，切換不會重掛表單。 */
export function ThemeSwitch({ className }: { className: string }) {
  const { t } = useTranslation();
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  return (
    <button type="button" className={className} onClick={toggleTheme}
      aria-label={t('shell.theme')} aria-pressed={theme === 'dark'}
      data-hint={t(theme === 'dark' ? 'shell.toLight' : 'shell.toDark')}>
      <span className={styles.eclipse} aria-hidden="true" />
    </button>
  );
}
