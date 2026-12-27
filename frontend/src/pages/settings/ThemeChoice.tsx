import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import { useUiStore } from '@/store/uiStore';
import dayPreview from '@/assets/sol-light.webp?inline';
import nightPreview from '@/assets/sol-dark.webp?inline';
import styles from './Settings.module.css';

export function ThemeChoice() {
  const { t } = useTranslation();
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  return (
    <div role="group" className={styles.themes} aria-label={t('settings.menuTheme')}>
      {(['light', 'dark'] as const).map((value) => (
        <button key={value} type="button" data-preview={value} aria-pressed={theme === value}
          aria-label={t(value === 'dark' ? 'settings.menuThemeDark' : 'settings.menuThemeLight')}
          onClick={() => theme !== value && toggleTheme()}>
          <img className={styles.preview} src={value === 'dark' ? nightPreview : dayPreview} alt="" draggable={false} />
          <span><Icon name={theme === value ? 'check' : value === 'light' ? 'sun' : 'moon'} size={18} /></span>
        </button>
      ))}
    </div>
  );
}
