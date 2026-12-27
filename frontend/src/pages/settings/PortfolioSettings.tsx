import { PortfolioLinks } from '@/components/PortfolioLinks/PortfolioLinks';
import { useTranslation } from 'react-i18next';
import { ActionButton } from '@/components/Icon/ActionButton';
import { PageHeading } from '@/components/PageHeading/PageHeading';
import { SegmentedControl } from '@/components/SegmentedControl/SegmentedControl';
import { useDraftLogout } from '@/features/journal/dailyDrafts';
import { CentsSwitch } from '@/features/kpi/MetricSwitch';
import { useUiStore } from '@/store/uiStore';
import { ThemeChoice } from './ThemeChoice';
import styles from './PortfolioSettings.module.css';

/** 公開展示只調整本機偏好，不載入帳戶維護、匯入匯出或連線管理。 */
export function PortfolioSettings() {
  const { t } = useTranslation();
  const lang = useUiStore(s => s.lang);
  const toggleLang = useUiStore(s => s.toggleLang);
  const grid = useUiStore(s => s.overviewGrid);
  const setGrid = useUiStore(s => s.setOverviewGrid);
  const logout = useDraftLogout();

  return (
    <div className={styles.page}>
      <PageHeading title={t('settings.title')} scene="settings">
        <ActionButton icon="signOut" label={t('settings.menuLogOut')} tone="soft" onClick={logout} />
      </PageHeading>
      <div className={styles.options}>
        <section>
          <h2>{t('settings.menuTheme')}</h2>
          <ThemeChoice />
        </section>
        <section>
          <h2>{t('portfolio.preferences')}</h2>
          <div className={styles.row}>
            <span>{t('settings.menuLanguage')}</span>
            <SegmentedControl label={t('settings.menuLanguage')} value={lang}
              onChange={value => { if (value !== lang) toggleLang(); }}
              options={[{ key: 'en', label: t('portfolio.english') }, { key: 'zh-Hant', label: t('portfolio.chinese') }]} />
          </div>
          <div className={styles.row}>
            <span>{t('portfolio.calendar')}</span>
            <SegmentedControl label={t('portfolio.calendar')} value={grid ? 'grid' : 'dial'}
              onChange={value => setGrid(value === 'grid')}
              options={[{ key: 'dial', label: t('portfolio.dial') }, { key: 'grid', label: t('portfolio.grid') }]} />
          </div>
          <div className={styles.precision}><CentsSwitch /></div>
          <p>{t('portfolio.local')}</p>
        </section>
      </div>
      <PortfolioLinks />
    </div>
  );
}
