import { useTranslation } from 'react-i18next';
import type { CSSProperties, KeyboardEvent } from 'react';
import { Icon, type IconName } from '@/components/Icon/Icon';
import { useUiStore, type TabKey } from '@/store/uiStore';
import { TAB_KEYS as sections } from '@/lib/route';
import { nextPaperKey } from '@/lib/solControls';
import styles from './MainNavigation.module.css';

const pages: Record<TabKey, IconName> = {
  dashboard: 'home',
  tradelog: 'trades',
  calendar: 'calendar',
  journal: 'notebook',
  reports: 'chart',
  funding: 'wallet',
  settings: 'gear',
};

function moveFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.ctrlKey || event.altKey || event.metaKey || event.nativeEvent.isComposing) return;
  const items = Array.from(event.currentTarget.querySelectorAll('button'));
  const index = items.findIndex((item) => item === event.target);
  const next = nextPaperKey(event.key, index, items.length);
  if (next === undefined) return;
  event.preventDefault();
  items[next].focus({ preventScroll: true });
}

export function MainNavigation({ onIntent }: { onIntent?: (key: TabKey) => void }) {
  const { t } = useTranslation();
  const tab = useUiStore((s) => s.tab);
  const setTab = useUiStore((s) => s.setTab);
  const navigate = (key: TabKey) => {
    const { journalPageTrade, dayPageDate } = useUiStore.getState();
    // 再按已開啟的分頁就回到頁首。當日頁和整頁筆記仍經原本的草稿守衛。
    if (tab === key && !journalPageTrade && !dayPageDate) {
      const content = document.getElementById('main-content');
      const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
      if (content?.scrollTop) content.scrollTo({ top: 0, behavior });
      if (window.scrollY) window.scrollTo({ top: 0, behavior });
      return;
    }
    setTab(key);
  };
  return (
    <nav className={styles.nav} aria-label={t('shell.navigation')} onKeyDown={moveFocus}
      style={{ '--active': sections.indexOf(tab), '--count': sections.length } as CSSProperties}>
      {sections.map((key) => (
        <button key={key} type="button" className={styles.item}
          aria-label={t(`nav.${key}`)}
          aria-current={tab === key ? 'page' : undefined}
          onPointerEnter={() => onIntent?.(key)}
          onFocus={() => onIntent?.(key)}
          onClick={() => navigate(key)}>
          <Icon name={pages[key]} size={21} />
        </button>
      ))}
    </nav>
  );
}
