import { PORTFOLIO } from '@/lib/apiConfig';
import { memo, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import { BrandLogo } from '@/components/BrandLogo/BrandLogo';
import { ErrorBoundary } from '@/components/ErrorBoundary/ErrorBoundary';
import { SearchField } from '@/components/SearchField/SearchField';
import { SheetPull } from '@/components/Modal/SheetPull';
import { useDialogFocus } from '@/components/Modal/useDialogFocus';
import { buildAccountNames } from '@/lib/accountLabel';
import { useOutsideClick } from '@/lib/useOutsideClick';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { useUiStore, NAME_TRANSLATIONS, type TabKey } from '@/store/uiStore';
import { useDraftLogout } from '@/features/journal/dailyDrafts';
import { useAuthStore } from '@/store/authStore';
import { AccountBadge } from '@/components/AccountBadge/AccountBadge';
import { useTrades } from '@/features/trades/useTrades';
import { useJournalReminder } from '@/features/journal/useJournalReminder';
import { toMetricsLang } from '@/i18n';
import type { Platform } from '@/types/trade';
import { DemoBanner } from '@/components/DemoBanner/DemoBanner';
import { useIsDemoAccount } from '@/features/auth/useIsDemoAccount';
import { ThemeSwitch } from './ThemeSwitch';
import { MainNavigation } from './MainNavigation';
import styles from './Topbar.module.css';

export function Topbar({ quickAction, home, onIntent }: {
  quickAction: ReactNode; home: boolean; onIntent?: (tab: TabKey) => void;
}) {
  const { t } = useTranslation();
  const isDemoAccount = useIsDemoAccount();
  const setTab = useUiStore((s) => s.setTab);
  const toggleLang = useUiStore((s) => s.toggleLang);
  const toggleAccount = useUiStore((s) => s.toggleAccount);

  return (
    <header className={styles.topbar} data-home={home || undefined}>
      {/* Left: wordmark + account switcher */}
      <div className={styles.left}>
        {/* 點 LOGO 回首頁（Dashboard）；setTab 會一併處理日記頁離開守衛與當日頁。 */}
        <button type="button" className={styles.logoBtn} onClick={() => setTab('dashboard')} aria-label={t('shell.home')}>
          <BrandLogo />
        </button>
        <AccountSwitcher onToggleAccount={toggleAccount} />
      </div>

      <MainNavigation onIntent={onIntent} />
      <div className={styles.tools}>
        {isDemoAccount && <DemoBanner />}

        {/* Right: reminder, lang, theme, user */}
        <div className={styles.right}>
          {/* 鈴鐺是導覽列裡唯一會做資料運算的小工具（依交易資料算缺日記數）；
              它出錯不該連累整條導覽列——安靜降級成不顯示，而不是彈出錯誤訊息。 */}
          {!PORTFOLIO && <ErrorBoundary fallback={null}>
            <JournalReminder />
          </ErrorBoundary>}
          <button type="button" className={styles.langBtn} onClick={toggleLang}
            data-hint={t('shell.switchLanguage')} aria-description={t('shell.switchLanguage')} aria-label={t('shell.langToggle')}>
            <Icon name="globe" size={20} />
          </button>
          <ThemeSwitch className={styles.iconBtn} />
          <UserMenu />
          {quickAction}
        </div>
      </div>
    </header>
  );
}

/** 日記提醒：今天有交易但還沒寫日記時顯示鈴鐺與數量，點擊直接開啟第一筆缺日記的交易。 */
const JournalReminder = /* @__PURE__ */ memo(function JournalReminder() {
  const { t } = useTranslation();
  const activeAccountIds = useUiStore((s) => s.activeAccountIds);
  const openJournalPage = useUiStore((s) => s.openJournalPage);
  // 資金和設定頁沒有交易清單，不要為了鈴鐺下載全部歷史。
  const needsHistory = useUiStore((s) => s.tab !== 'funding' && s.tab !== 'settings');
  const { data: trades = [] } = useTrades(activeAccountIds, { enabled: needsHistory });
  const { data } = useJournalReminder(activeAccountIds, needsHistory ? trades : undefined);
  const missing = data?.missingCount ?? 0;

  if (missing === 0) return null;

  return (
    <button
      type="button"
      className={styles.reminderBtn}
      aria-label={t('journal.reminder', { count: missing })}
      onClick={() => {
        const first = data?.missingTrades[0];
        if (first) openJournalPage(first);
      }}
    >
      <Icon name="bell" size={20} />
      <span className={styles.reminderDot} aria-hidden="true">{missing > 99 ? '99+' : missing}</span>
    </button>
  );
});

/** 同名平台用顯示順序區分，保留收起的平台及原名已佔用的序號。 */
function platformGroups(platforms: Platform[], displayName: (name: string) => string) {
  const names = platforms.map((p) => displayName(p.name));
  const key = (name: string) => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toUpperCase();
  const keys = names.map(key);
  // 0 代表名稱唯一，原名先全部保留，例如使用者已自訂「Apex (1)」。
  const next = new Map<string, number>();
  for (const base of keys) next.set(base, next.has(base) ? 1 : 0);
  return platforms.map((platform, i) => {
    const name = names[i];
    const base = keys[i];
    let number = next.get(base);
    if (!number) return { ...platform, name };
    while (next.has(`${base} (${number})`)) number++;
    next.set(base, number + 1);
    return { ...platform, name: `${name} (${number})` };
  });
}

const AccountSwitcher = memo(function AccountSwitcher({
  onToggleAccount,
}: {
  onToggleAccount: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const displayName = (name: string) =>
    toMetricsLang(i18n.language) === 'zh' ? (NAME_TRANSLATIONS[name] ?? name) : name;
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const platforms = useUiStore((s) => s.platforms);
  const activeAccountIds = useUiStore((s) => s.activeAccountIds);
  const setTab = useUiStore((s) => s.setTab);
  const setSelection = useUiStore((s) => s.setActiveAccountIds);
  const showArchived = useUiStore((s) => s.showArchivedAccounts);
  const setShowArchived = useUiStore((s) => s.setShowArchivedAccounts);
  const isMobile = useMediaQuery('(max-width: 640px)');
  // 桌面用點外部關閉的 dropdown；手機改用 bottom sheet（自帶遮罩關閉）。
  const ref = useOutsideClick<HTMLDivElement>(open && !isMobile, () => setOpen(false));
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  const sheet = useDialogFocus(open && isMobile, close);

  // 封存帳戶預設收起；但「已勾選」的封存帳戶一律列出——它仍計入 Dashboard／報表，
  // 藏起來會讓使用者看不出數字裡為什麼有它，也沒辦法取消勾選。
  // 平台、全選與單戶共用同一份可見清單。只有封存戶的群組隨帳戶收起。
  const visiblePlatforms = (open ? platformGroups(platforms, displayName) : []).flatMap((platform) => {
    const accounts = platform.accounts.filter((a) => !a.archivedAt || showArchived || activeAccountIds.includes(a.id));
    return accounts.length || !platform.accounts.length ? [{ ...platform, accounts }] : [];
  });
  const archivedCount = platforms.reduce((n, p) => n + p.accounts.filter((a) => a.archivedAt).length, 0);
  const archivedToggleLabel = t('shell.showArchived', { count: archivedCount });
  const archivedToggle = (className: string) =>
    archivedCount > 0 ? (
      <button type="button" className={className} onClick={() => setShowArchived(!showArchived)} aria-pressed={showArchived} aria-label={archivedToggleLabel}>
        <Icon name="archive" /> {archivedCount} <Icon name={showArchived ? 'eye' : 'eyeOff'} />
      </button>
    ) : null;

  const shown = visiblePlatforms.flatMap((p) => p.accounts.map((a) => a.id));
  const selectOnly = (ids: string[]) => {
    setSelection(ids);
    close();
  };
  const allSelected = shown.every((id) => activeAccountIds.includes(id));
  const labels = buildAccountNames(platforms, displayName);
  // 搜尋只縮小下方清單。帳戶總數與勾選範圍一律依可見的原清單，直到使用者明確選取。
  const normalize = (value: string) => value.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, '');
  const query = normalize(search);
  const matches = query ? visiblePlatforms.flatMap((platform) => {
    const accounts = platform.accounts.filter((a) =>
      normalize(`${platform.name} ${labels.get(a.id)?.full ?? a.name}`).includes(query));
    return accounts.length ? [{ ...platform, accounts }] : [];
  }) : visiblePlatforms;
  const soleMatch = query && matches.length === 1 && matches[0].accounts.length === 1
    ? matches[0].accounts[0].id : null;
  const selected = activeAccountIds.filter((id) => labels.has(id));
  const label = selected.length > 1
    ? `${selected.length} ${t('shell.accountsSelected')}`
    : labels.get(selected[0])?.full ?? '—';
  const accountList = (
    <>
      <div className={styles.accountTools}>
        {(shown.length > 1 || !!search) && (
          <div className={styles.selectionActions}>
            <span aria-live="polite">{activeAccountIds.length} / {shown.length}</span>
            {(shown.length > 5 || !!search) && (
              <div className={styles.findAccount} onKeyDown={(e) => {
                if (e.key !== 'Enter' || !soleMatch || !(e.target instanceof HTMLInputElement)
                  || e.nativeEvent.isComposing || e.keyCode === 229) return;
                e.preventDefault();
                selectOnly([soleMatch]);
              }}>
                <SearchField value={search} onChange={setSearch} label={t('shell.searchAccounts')} />
              </div>
            )}
            {!query && (
              <button type="button" aria-label={t('shell.selectVisible', { count: shown.length })} aria-disabled={allSelected} onClick={() => !allSelected && setSelection(shown)}>
                <Icon name="selectAll" />
              </button>
            )}
          </div>
        )}
        {archivedToggle(styles.menuToggle)}
      </div>
      {!!query && !matches.length && <div className={styles.noAccount} role="status">{t('shell.noMatch')}</div>}
      {matches.map((p) => (
        <div key={p.id}>
          {p.accounts.length > 1 && !query ? (
            <button type="button" className={styles.platformShortcut}
              aria-label={t('shell.onlyPlatform', { platform: p.name, count: p.accounts.length })}
              onClick={() => selectOnly(p.accounts.map((a) => a.id))}>
              <span>{p.name}</span>
              <span className="mono">{p.accounts.length}</span>
              <Icon name="filter" size={18} />
            </button>
          ) : (
            <div className={isMobile ? styles.sheetGroupLabel : styles.menuGroupLabel}>{p.name}</div>
          )}
          {p.accounts.map((a) => {
            const checked = activeAccountIds.includes(a.id);
            const sole = checked && activeAccountIds.length === 1;
            return (
              <div className={styles.accountRow} key={a.id}>
                <button
                  type="button"
                  className={isMobile ? styles.sheetRow : styles.menuRow}
                  aria-pressed={checked}
                  aria-disabled={sole}
                  onClick={() => !sole && onToggleAccount(a.id)}
                >
                  <span className={isMobile
                    ? `${styles.sheetCheckbox} ${checked ? styles.sheetCheckboxOn : ''}`
                    : `${styles.checkbox} ${checked ? styles.checkboxOn : ''}`}>
                    {checked && <Icon name="check" size={12} />}
                  </span>
                  <span className={styles.menuRowLabel}>{labels.get(a.id)?.withinPlatform}</span>
                  <span className={styles.menuRowBadges}>
                    {a.archivedAt && <span className={styles.archivedTag}>{t('shell.archivedTag')}</span>}
                    {!PORTFOLIO && a.stage && <AccountBadge value={a.stage} />}
                    {!PORTFOLIO && a.status && <AccountBadge value={a.status} />}
                  </span>
                </button>
                {shown.length > 1 && (
                  <button
                    type="button"
                    className={styles.only}
                    aria-label={t('shell.onlyAccount', { account: labels.get(a.id)?.full })}
                    onClick={() => selectOnly([a.id])}
                  >
                    <Icon name="filter" size={18} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ))}
      {!PORTFOLIO && <button
        type="button"
        className={isMobile ? styles.sheetManage : styles.menuLink}
        aria-label={t('shell.managePlatforms')}
        onClick={() => { setTab('settings'); close(); }}
      >
        <Icon name="gear" />
      </button>}
    </>
  );

  return (
    <div
      className={styles.dropdownRoot}
      ref={ref}
      data-dropdown-root="true"
      onBlur={(e) => {
        if (open && !isMobile && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (open && !isMobile && e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          close();
        }
      }}
    >
      <button
        ref={trigger} type="button" className={styles.switcher} aria-label={label}
        data-hint={open ? '' : [t('shell.switchAccount'), label].join(' · ')}
        aria-description={t('shell.switchAccount')} aria-expanded={open} aria-controls={open ? panelId : undefined}
        aria-haspopup={isMobile ? 'dialog' : undefined} onClick={() => { setSearch(''); setOpen((o) => !o); }}
      >
        {selected.length > 1 && <Icon name="wallet" size={17} />}
        <span className={styles.switcherLabel}>
          {selected.length > 1 ? selected.length : labels.get(selected[0])?.short ?? '—'}
        </span>
        <Icon name="chevronDown" size={11} />
      </button>
      {open && !isMobile && (
        <div id={panelId} role="group" aria-label={t('shell.switchAccount')} className={`${styles.menu} ${styles.switcherMenu}`}>
          {accountList}
        </div>
      )}
      {open && isMobile && (
        <div className={styles.sheetOverlay} onClick={close}>
          <div
            ref={sheet}
            id={panelId}
            className={styles.accountSheet}
            data-searchable={shown.length > 5 || !!search || undefined}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label={t('shell.switchAccount')}
            aria-modal="true"
            tabIndex={-1}
          >
            <SheetPull onDismiss={close} />
            <div className={styles.sheetTitle}>
              {t('shell.switchAccount')}
              <button type="button" onClick={close} aria-label={t('shell.done')}><Icon name="check" size={22} /></button>
            </div>
            {accountList}
          </div>
        </div>
      )}
    </div>
  );
});

const UserMenu = memo(function UserMenu() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useOutsideClick<HTMLDivElement>(open, () => setOpen(false));
  const setTab = useUiStore((s) => s.setTab);
  const user = useAuthStore((s) => s.user);
  const logout = useDraftLogout();
  const userName = user?.name ?? 'Trader';
  const userEmail = user?.email ?? '';
  const initials = userName.trim().split(/\s+/).slice(0, 2).map((w) => Array.from(w)[0]).join('').toUpperCase() || 'T';
  const label = t('shell.userMenu', { initials });
  const menuId = useId();
  const trigger = useRef<HTMLButtonElement>(null);

  return (
    <div
      className={styles.dropdownRoot} ref={ref} data-dropdown-root="true"
      onBlur={(e) => {
        if (open && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        // 當分頁還在載入，登出可能是整份文件最後一個按鈕。Tab 到網址列時
        // blur 的 relatedTarget 是 null，等瀏覽器完成移動再檢查，勿攔截原生 Tab。
        if (open && e.key === 'Tab') {
          const menu = e.currentTarget;
          requestAnimationFrame(() => {
            if (!menu.contains(document.activeElement)) setOpen(false);
          });
        }
        if (open && e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          setOpen(false);
          trigger.current?.focus({ preventScroll: true });
        }
      }}
    >
      <button
        ref={trigger} type="button" className={styles.avatar} aria-label={label}
        aria-description={userName} aria-controls={open ? menuId : undefined}
        aria-expanded={open} onClick={() => setOpen((o) => !o)}
      >
        {initials}
      </button>
      {open && (
        <div id={menuId} className={`${styles.menu} ${styles.userMenu}`} role="group" aria-label={label}>
          <div className={styles.userHeader}>
            <div className={styles.avatarLg}>{initials}</div>
            <div className={styles.userInfo}>
              <div className={styles.userName}>{userName}</div>
              <div className={styles.userEmail}>{userEmail}</div>
            </div>
          </div>
          <button
            type="button"
            className={styles.menuItem} aria-label={t(PORTFOLIO ? 'settings.title' : 'shell.accountSettings')}
            onClick={() => {
              setTab('settings');
              setOpen(false);
            }}
          >
            <Icon name="gear" size={21} />
          </button>
          <button type="button" className={styles.menuItem} aria-label={t('shell.logOut')}
            onClick={() => {
              setOpen(false);
              trigger.current?.focus({ preventScroll: true });
              logout();
            }}>
            <Icon name="signOut" size={21} />
          </button>
        </div>
      )}
    </div>
  );
});
