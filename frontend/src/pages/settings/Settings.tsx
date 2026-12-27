import { isStrategy } from '@/lib/strategy';
import { ThemeChoice } from './ThemeChoice';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useIsDemoAccount } from '@/features/auth/useIsDemoAccount';
import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/Icon/Icon';
import { PageHeading } from '@/components/PageHeading/PageHeading';
import { ChipEditor } from '@/components/ChipEditor/ChipEditor';
import { PlatformsManager } from './PlatformsManager';
import { Dropdown } from '@/components/Dropdown/Dropdown';
import { MobileSheet } from '@/components/MobileSheet/MobileSheet';
import { useUiStore, NAME_TRANSLATIONS } from '@/store/uiStore';
import { useDraftLogout } from '@/features/journal/dailyDrafts';
import { useAuthStore } from '@/store/authStore';
import { useSettingsController } from '@/features/settings/useSettingsController';
import { AccountScope } from '@/components/AccountScope/AccountScope';
import { readBackup } from '@/features/settings/readBackup';
import { API_BASE_URL } from '@/lib/apiConfig';
import { downloadTextFile, sampleCsv } from '@/lib/csv';
import { todayISO } from '@/lib/today';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { toMetricsLang } from '@/i18n';
import { ChangePasswordSection, ProfileSection } from './AccountSecuritySections';
import { UserManagementSection } from './UserManagementSection';
import { AiConnectSection } from './AiConnectSection';
import { ActionButton } from '@/components/Icon/ActionButton';
import { useTradeFiles } from '../tradeLog/useTradeFiles';
import styles from './Settings.module.css';

/**
 * 設定在桌面切換圖示與面板，手機以全螢幕面板顯示選取內容。
 * 兩者共用同一批資料維護元件與 controller，僅版面不同。
 */
export function Settings() {
  const isMobile = useMediaQuery('(max-width: 640px)');
  // 選單可隨寬度切換，但已開啟的面板須保留實例，直到使用者主動返回。
  // 否則旋轉螢幕會卸載表單，連同匯入對應、勾選與重試用的 requestId 一起遺失。
  const [editing, setEditing] = useState(false);
  const [sheet, setSheet] = useState<MobileSheetKey | null>(null);
  const trackEditor = useCallback((open: boolean) => {
    // 縮窄後才完成操作時，保留回執和鍵盤焦點，交由「返回」回選單。
    if (open || !isMobile) setEditing(open);
  }, [isMobile]);
  if (sheet || (isMobile && !editing)) return <SettingsMobileMenu sheet={sheet} setSheet={setSheet} />;
  return <SettingsDesktop onEdit={trackEditor} onBack={() => setEditing(false)} />;
}

function SettingsDesktop({ onEdit, onBack }: { onEdit: (open: boolean) => void; onBack: () => void }) {
  const [activePanel, setActivePanel] = useState<SettingsPanelKey>('platforms');
  const { t, i18n } = useTranslation();
  const isZh = toMetricsLang(i18n.language) === 'zh';
  const demo = useIsDemoAccount();
  const tagsList = useUiStore((s) => s.tagsList).filter(isStrategy);
  const user = useAuthStore((s) => s.user);
  const controller = useSettingsController();
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (activePanel === 'users' && !user?.isAdmin) setActivePanel('profileSecurity');
  }, [activePanel, user?.isAdmin]);

  /**
   * 切換分頁後把捲軸帶回頂端。
   *
   * 舊分頁很長（例如平台清單）、新分頁很短時，捲動位置會停在新內容下方，
   * 使用者看到的是一整片空白背景——暗色主題下就是全黑，第一次遇到會以為當機。
   *
   * 捲動容器會隨版型改變（手機是 .app-content、桌面是視窗），所以往上找最近的
   * 可捲動祖先而不是寫死某個選擇器；兩者都歸零，不必判斷現在是哪一種。
   */
  useEffect(() => {
    let node: HTMLElement | null = panelRef.current?.parentElement ?? null;
    while (node) {
      const overflowY = getComputedStyle(node).overflowY;
      if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
        node.scrollTop = 0;
        break;
      }
      node = node.parentElement;
    }
    window.scrollTo({ top: 0 });
  }, [activePanel]);
  const displayName = (name: string) => (isZh ? (NAME_TRANSLATIONS[name] ?? name) : name);

  const showPanel = (key: SettingsPanelKey) => {
    if (key !== activePanel) onEdit(false);
    setActivePanel(key);
  };

  const panels: Array<{ key: SettingsPanelKey; label: string }> = [
    { key: 'platforms', label: t('settings.platformsTitle') },
    { key: 'tradeData', label: t('settings.tradeDataTitle') },
    { key: 'tags', label: t('settings.tagsTitle') },
    { key: 'profileSecurity', label: t('settings.menuProfileSecurity') },
    ...(API_BASE_URL ? [{ key: 'aiConnect' as const, label: t('settings.aiTitle') }] : []),
    ...(API_BASE_URL && user?.isAdmin ? [{ key: 'users' as const, label: t('settings.usersTitle') }] : []),
    { key: 'export', label: t('settings.menuFullDataExport') },
  ];

  return (
    <div className={styles.groupedPage}>
      <div className={styles.panelBack}>
        <ActionButton icon="arrowLeft" tone="soft" label={t('dayPage.back')} onClick={onBack} />
      </div>
      <div className={styles.header}>
        <PageHeading title={t('settings.title')} scene="settings" />
        <nav className={styles.panelNav} aria-label={t('settings.title')}>
          {panels.map((panel) => (
            <button
              key={panel.key}
              type="button"
              className={`${styles.panelItem} ${activePanel === panel.key ? styles.itemActive : ''}`}
              aria-label={panel.label}
              aria-current={activePanel === panel.key ? 'page' : undefined}
              onClick={() => showPanel(panel.key)}
            >
              <Icon name={panelIcons[panel.key]} size={22} />
            </button>
          ))}
        </nav>
      </div>

      <div className={styles.desktopLayout}>
        <div className={styles.preferences}>
          <Identity onClick={() => showPanel('profileSecurity')} />
          <ThemeChoice />
        </div>
        <section ref={panelRef} className={styles.panel} aria-live="polite"
          onChangeCapture={() => {
            if (activePanel === 'tags' || activePanel === 'profileSecurity' || activePanel === 'aiConnect' || activePanel === 'users') onEdit(true);
          }}>
          {activePanel === 'platforms' && (
            <PlatformsManager controller={controller} displayName={displayName} onEdit={onEdit} />
          )}
          {activePanel === 'tradeData' && (
            <SettingsPanel title={t('settings.tradeDataTitle')}>
              <TradeDataActions onEdit={onEdit} />
            </SettingsPanel>
          )}
          {activePanel === 'tags' && (
            <SettingsPanel title={t('settings.tagsTitle')} desc={demo ? t('shell.demoShort') : undefined}>
              <ChipEditor
                readOnly={demo}
                items={tagsList}
                onAdd={(tag) => controller.addTag(tag)}
                onRemove={(tag) => controller.removeTag(tag)}
                placeholder={t('settings.addTag')}
              />
            </SettingsPanel>
          )}
          {activePanel === 'profileSecurity' && (
            <SettingsPanel title={t('settings.menuProfileSecurity')}>
              <ProfileSection bare />
              {API_BASE_URL && (
                <div className={styles.panelSubsection}>
                  <div className={styles.panelSubsectionTitle}>{t('settings.passwordTitle')}</div>
                  <div className={styles.panelSubsectionDesc}>{t('settings.passwordSubtitle')}</div>
                  <ChangePasswordSection withProfile />
                </div>
              )}
            </SettingsPanel>
          )}
          {activePanel === 'aiConnect' && API_BASE_URL && (
            <SettingsPanel title={t('settings.aiTitle')}>
              <AiConnectSection />
            </SettingsPanel>
          )}
          {activePanel === 'users' && API_BASE_URL && user?.isAdmin && (
            <SettingsPanel title={t('settings.usersTitle')}>
              <UserManagementSection />
            </SettingsPanel>
          )}
          {activePanel === 'export' && (
            <SettingsPanel title={t('settings.menuFullDataExport')} desc={t('settings.exportSubtitle')}>
              <DataExportButton />
            </SettingsPanel>
          )}
        </section>
      </div>
    </div>
  );
}

type SettingsPanelKey = 'platforms' | 'tradeData' | 'tags' | 'profileSecurity' | 'aiConnect' | 'users' | 'export';

const panelIcons: Record<SettingsPanelKey, IconName> = {
  platforms: 'building', tradeData: 'transfer', tags: 'tags', profileSecurity: 'person', aiConnect: 'link', users: 'people', export: 'download',
};

function SettingsPanel({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <>
      <div className={styles.panelHeader}>
        <h2 className={styles.panelTitle}>{title}</h2>
        {desc && <div className={styles.panelDesc}>{desc}</div>}
      </div>
      <div className={styles.panelContent}>{children}</div>
    </>
  );
}

function TradeDataActions({ onEdit }: { onEdit?: (open: boolean) => void }) {
  const { t } = useTranslation();
  const {
    activeAccountIds, accountOptions, importAccountId, setImportAccountId,
    buttons, dialog, csvBusy, csvNotice, csvError, handleExportCsv,
  } = useTradeFiles({ onEdit });

  return (
    <div className={styles.tradeDataActions}>
      <div className={styles.tradeDataGroup}>
        <div className={styles.panelSubsectionTitle}>{t('settings.importAccountTitle')}</div>
        <label className={styles.importAccountField}>
          <span className="sr-only">{t('tradeForm.account')}</span>
          <Dropdown label={t('tradeForm.account')}
            options={accountOptions.map(({ id, label }) => ({ value: id, label }))}
            value={importAccountId} onChange={setImportAccountId} placeholder={t('tradeForm.selectAccount')} />
        </label>
        <div className={styles.tradeDataButtons}>
          {buttons}
          <ActionButton icon="document" label={t('tradelog.downloadSample')}
            onClick={() => downloadTextFile('trades-sample.csv', sampleCsv())} />
        </div>
      </div>
      <div className={styles.panelSubsection}>
        <AccountScope label={t('settings.csvScope')} />
        <ActionButton icon="download" tone="primary" disabled={!activeAccountIds.length} busy={csvBusy}
          label={csvBusy ? t('tradelog.exporting') : t('tradelog.exportCsv')} onClick={() => void handleExportCsv()} />
      </div>
      {csvNotice != null && <div className={styles.tradeDataNotice} role="status">{csvNotice}</div>}
      {csvError && <div className={styles.tradeDataError} role="alert">{csvError}</div>}
      {dialog}
    </div>
  );
}

function DataExportButton() {
  const { t } = useTranslation();
  const version = useUiStore((s) => s.settingsVersion);
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const handleExport = async () => {
    setBusy(true);
    setError(false);
    setSummary('');
    try {
      const { text, data } = await readBackup();
      if (useUiStore.getState().settingsVersion !== version) return;
      downloadTextFile(`keel-export-${todayISO()}.json`, text);
      setSummary(t('settings.exportCounts', data.counts));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.ruleActions}>
      <ActionButton icon="download" tone="primary" size="lg" label={t(busy ? 'settings.exporting' : 'settings.exportBtn')}
        onClick={() => void handleExport()} busy={busy} />
      {summary && <span className={styles.tradeDataNotice} role="status">{summary}</span>}
      {error && <span className={styles.exportError} role="alert">{t('settings.exportError')}</span>}
    </div>
  );
}

function Identity({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const userName = user?.name ?? 'Trader';
  const userEmail = user?.email ?? '';
  const initials = userName.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();

  return (
    <button type="button" className={styles.profileCard} onClick={onClick}
      data-hint={t('settings.profileTitle')} aria-description={t('settings.profileTitle')}>
      <span className={styles.avatar} aria-hidden="true">{initials}</span>
      <span className={styles.profileInfo}>
        <span className={styles.profileName}>{userName}</span>
        <span className={`${styles.profileEmail} mono`}>{userEmail}</span>
      </span>
      <Icon name="pencil" size={18} />
    </button>
  );
}

/** 手機以主題預覽與圖示進入相同的資料維護元件。 */
type MobileSheetKey = 'users' | 'aiConnect' | 'profile' | 'tags' | 'platforms' | 'password' | 'tradeData' | 'export';

function SettingsMobileMenu({ sheet, setSheet }: {
  sheet: MobileSheetKey | null;
  setSheet: (value: MobileSheetKey | null) => void;
}) {
  const { t, i18n } = useTranslation();
  const isZh = toMetricsLang(i18n.language) === 'zh';
  const controller = useSettingsController();
  const user = useAuthStore((s) => s.user);
  const logout = useDraftLogout();
  const demo = useIsDemoAccount();
  const tagsList = useUiStore((s) => s.tagsList).filter(isStrategy);
  const platforms = useUiStore((s) => s.platforms);
  const toggleLang = useUiStore((s) => s.toggleLang);

  useEffect(() => {
    if (sheet === 'users' && !user?.isAdmin) setSheet(null);
  }, [sheet, setSheet, user?.isAdmin]);
  const displayName = (name: string) => (isZh ? (NAME_TRANSLATIONS[name] ?? name) : name);

  return (
    <div className={styles.menu}>
      <PageHeading title={t('settings.title')} scene="settings">
        <ActionButton icon="globe" tone="soft" label={t('settings.menuLanguage')} aria-description={isZh ? 'EN' : 'ZH'}
          onClick={toggleLang} />
      </PageHeading>
      <div className={styles.profileRow}>
        <Identity onClick={() => setSheet('profile')} />
        {API_BASE_URL && <ActionButton icon="key" label={t('settings.menuChangePassword')} onClick={() => setSheet('password')} />}
      </div>

      <ThemeChoice />

      <nav aria-label={t('settings.title')} className={styles.settingsGrid}>
        <button type="button" aria-label={t('settings.platformsTitle')} onClick={() => setSheet('platforms')}>
          <Icon name={panelIcons.platforms} size={28} /><span className="mono">{platforms.length}</span>
        </button>
        <button type="button" aria-label={t('settings.tagsTitle')} onClick={() => setSheet('tags')}>
          <Icon name={panelIcons.tags} size={28} /><span className="mono">{tagsList.length}</span>
        </button>
        <button type="button" aria-label={t('settings.tradeDataTitle')} onClick={() => setSheet('tradeData')}>
          <Icon name={panelIcons.tradeData} size={28} /><span className="mono">CSV</span>
        </button>
        <button type="button" aria-label={t('settings.exportBtn')} onClick={() => setSheet('export')}>
          <Icon name={panelIcons.export} size={28} /><span className="mono">JSON</span>
        </button>
        {API_BASE_URL && (
          <ActionButton icon="link" label={t('settings.aiTitle')} onClick={() => setSheet('aiConnect')} />
        )}
        {API_BASE_URL && user?.isAdmin && (
          <ActionButton icon="people" label={t('settings.usersTitle')} onClick={() => setSheet('users')} />
        )}
      </nav>
      <div className={styles.logout}>
        <ActionButton icon="signOut" tone="danger" label={t('settings.menuLogOut')} onClick={logout} />
      </div>

      <MobileSheet open={sheet === 'profile'} onClose={() => setSheet(null)} title={t('settings.profileTitle')}>
        <ProfileSection />
      </MobileSheet>
      <MobileSheet open={sheet === 'platforms'} onClose={() => setSheet(null)} title={t('settings.platformsTitle')}>
        <PlatformsManager controller={controller} displayName={displayName} />
      </MobileSheet>
      {API_BASE_URL && (
        <MobileSheet open={sheet === 'password'} onClose={() => setSheet(null)} title={t('settings.passwordTitle')}
          subtitle={t('settings.passwordSubtitle')}>
          <ChangePasswordSection />
        </MobileSheet>
      )}
      {API_BASE_URL && (
        <MobileSheet open={sheet === 'aiConnect'} onClose={() => setSheet(null)} title={t('settings.aiTitle')}>
          <AiConnectSection />
        </MobileSheet>
      )}
      {API_BASE_URL && user?.isAdmin && (
        <MobileSheet open={sheet === 'users'} onClose={() => setSheet(null)}
          title={t('settings.usersTitle')} subtitle={t('settings.usersSubtitle')}>
          <UserManagementSection />
        </MobileSheet>
      )}
      <MobileSheet open={sheet === 'tags'} onClose={() => setSheet(null)} title={t('settings.tagsTitle')}
        subtitle={t(demo ? 'shell.demoShort' : 'settings.tagsSubtitle')}>
        <ChipEditor
          readOnly={demo}
          items={tagsList}
          onAdd={(tag) => controller.addTag(tag)}
          onRemove={controller.removeTag}
          placeholder={t('settings.addTag')}
        />
      </MobileSheet>
      <MobileSheet open={sheet === 'tradeData'} onClose={() => setSheet(null)} title={t('settings.tradeDataTitle')}>
        <TradeDataActions />
      </MobileSheet>
      <MobileSheet open={sheet === 'export'} onClose={() => setSheet(null)} title={t('settings.exportTitle')}>
        <div className={styles.sheetIntro}>{t('settings.exportSubtitle')}</div>
        <DataExportButton />
      </MobileSheet>
    </div>
  );
}
