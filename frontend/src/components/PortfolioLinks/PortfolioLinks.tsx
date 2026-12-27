import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import { useUiStore } from '@/store/uiStore';
import styles from './PortfolioLinks.module.css';

const repository = 'https://github.com/Chi19961122/keel-portfolio';

export function PortfolioLinks() {
  const { t } = useTranslation();
  const lang = useUiStore(s => s.lang);
  const history = lang === 'en' ? 'english.md#development-history' : 'history.md';
  return (
    <div className={styles.links}>
      <a href={repository + '/blob/main/docs/' + history} target="_blank" rel="noopener noreferrer">
        {t('portfolio.history')} <Icon name="arrowUpRight" size={14} />
      </a>
      <span aria-hidden="true" />
      <a href={repository} target="_blank" rel="noopener noreferrer">
        GitHub <Icon name="arrowUpRight" size={14} />
      </a>
    </div>
  );
}
