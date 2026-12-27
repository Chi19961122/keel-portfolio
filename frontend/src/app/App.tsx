import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { LoadingState, ErrorState } from '@/components/QueryState/QueryState';
import { prepareInstruments } from '@/features/instruments/useInstruments';
import { useInitialSettings } from '@/features/settings/useSettingsController';
import { Topbar } from '@/components/Topbar/Topbar';
import { ControlHint } from '@/components/ControlHint/ControlHint';
import { Icon } from '@/components/Icon/Icon';
import { ErrorBoundary } from '@/components/ErrorBoundary/ErrorBoundary';
import { useToastStore } from '@/store/toastStore';
import { ToastViewport } from '@/components/Toast/Toast';
import { toMetricsLang } from '@/i18n';
import { fmtFullDate } from '@/lib/format';
import { ListScope } from './ListScope';
import { usePagePosition } from './usePagePosition';
import type { Trade } from '@/types/trade';
import type { AccountTransaction, TransactionType } from '@/types/transaction';
import { LoginCard } from '@/pages/login/LoginCard';
import { ResetPasswordCard } from '@/pages/login/ResetPasswordCard';
import { OAuthConsentCard } from '@/pages/oauth/OAuthConsentCard';
import type { OAuthRequest } from '@/lib/oauthRequest';
import { useUiStore, type TabKey } from '@/store/uiStore';
import { DailyDraftProvider } from '@/features/journal/DailyDraftProvider';
import { useAuthStore } from '@/store/authStore';
import { PortfolioLogin } from '@/pages/login/PortfolioLogin';
import { API_BASE_URL, PORTFOLIO } from '@/lib/apiConfig';
import { canPrepareView, useViewPreparation } from './useViewPreparation';
import { deferredView } from './deferredView';

const TransactionModal = PORTFOLIO ? null : deferredView('TransactionModal', () => import('@/pages/funding/TransactionModal').then((m) => m.TransactionModal), (props) => props.onClose);
const Dashboard = deferredView('Dashboard', () => import('@/pages/dashboard/Dashboard').then((m) => m.Dashboard));
const TradeLog = deferredView('TradeLog', () => import('@/pages/tradeLog/TradeLog').then((m) => m.TradeLog));
const CalendarPage = deferredView('CalendarPage', () => import('@/pages/calendar/CalendarPage').then((m) => m.CalendarPage));
const Reports = deferredView('Reports', PORTFOLIO
  ? () => import('@/pages/reports/Allocation').then((m) => m.Allocation)
  : () => import('@/pages/reports/Reports').then((m) => m.Reports));
const FundingPage = PORTFOLIO ? null : deferredView('FundingPage', () => import('@/pages/funding/FundingPage').then((m) => m.FundingPage));
const Settings = deferredView('Settings', PORTFOLIO
  ? () => import('@/pages/settings/PortfolioSettings').then((m) => m.PortfolioSettings)
  : () => import('@/pages/settings/Settings').then((m) => m.Settings));
const JournalPage = deferredView('JournalPage', () => import('@/pages/journal/JournalPage').then((m) => m.JournalPage));
const JournalModal = deferredView('JournalModal', () => import('@/pages/journal/JournalModal').then((m) => m.JournalModal), (props) => props.onClose);
const JournalFeedPage = deferredView('JournalFeedPage', () => import('@/pages/journal/JournalFeedPage').then((m) => m.JournalFeedPage));
const DayPage = deferredView('DayPage', () => import('@/pages/dayPage/DayPage').then((m) => m.DayPage));
const DailySummaryEditor = deferredView('DailySummaryEditor', () => import('@/pages/journal/DailySummaryEditor').then((m) => m.DailySummaryEditor), (props) => props.onClose);
const AddEditTradeModal = deferredView('AddEditTradeModal', () => import('@/pages/tradeLog/AddEditTradeModal').then((m) => m.AddEditTradeModal), (props) => props.onClose);

// 日輪可以直接開單，不必先造訪交易清單。只準備程式和共用商品規格，不建立草稿。
const tradeEntry = {
  async preload(client: QueryClient) {
    if (PORTFOLIO) return AddEditTradeModal.preload(client);
    await Promise.all([AddEditTradeModal.preload(client), prepareInstruments(client)]);
  },
};
const overviewActions = {
  async preload(client: QueryClient) {
    await Promise.all([TradeLog.preload(client), tradeEntry.preload(client)]);
  },
};

const pages = {
  dashboard: Dashboard, tradelog: TradeLog, calendar: CalendarPage, journal: JournalFeedPage,
  reports: Reports, funding: FundingPage ?? Dashboard, settings: Settings,
} as const;

// 首頁才額外準備報表。從帳本或設定直入時保留圖表按需載入。
// 這裡只載入分頁程式，帳戶、帳目與筆記仍由實際開啟的畫面讀取。
const standardViews = [CalendarPage, JournalFeedPage, ...(FundingPage ? [FundingPage] : []), Settings, TradeLog];
const navigation = {
  async preload(client: QueryClient) {
    await Promise.all(standardViews.map(view => view.preload(client)));
  },
};
const overviewNavigation = {
  async preload(client: QueryClient) {
    await Promise.all([navigation.preload(client), Reports.preload(client), JournalModal.preload(client)]);
  },
};

// 日明細和覆盤頁可以直接開編輯器。先讓共用模組就緒，焦點不必經過短暫的讀取面板。
const reviewActions = {
  async preload(client: QueryClient) {
    await Promise.all([DayPage.preload(client), JournalModal.preload(client), DailySummaryEditor.preload(client)]);
  },
};

/**
 * 依 Topbar 選取的分頁切換畫面（client-side，無重新載入）。所有分頁皆已實作。
 * 未登入時顯示登入卡；整頁 Journal 開啟時取代分頁內容（切換分頁會自動關閉）。
 * 每日總結編輯器為全域覆蓋層，可由 Journal feed 或 Calendar 日明細開啟。
 *
 * 例外邊界（ErrorBoundary）分層：
 * 1. 頁面內容層——包住 `<main>` 整個分頁區塊，`resetKeys=[tab]` 讓「切分頁」順便重置邊界；
 *    Topbar（導覽列／帳戶切換器）與新增捷徑留在邊界之外，任一分頁 render 掛掉都不影響它們，
 *    使用者永遠有路徑（點導覽列）離開壞掉的畫面。
 * 2. 各浮層獨立一層（variant="overlay"）——AddEditTradeModal / JournalModal / DailySummaryEditor
 *    各自包一層，一個 modal 的錯誤不會波及頁面其他部分；fallback 自帶遮罩＋卡片（因為出錯時
 *    該 modal 原本的外殼也被拆掉了），並帶「關閉」動作把該浮層的全域開關關掉。
 */
export function App({ oauthRequest = null }: { oauthRequest?: OAuthRequest | null } = {}) {
  return <><ControlHint /><Session initialOAuthRequest={oauthRequest} /></>;
}

function Session({ initialOAuthRequest }: { initialOAuthRequest: OAuthRequest | null }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  // 未登入且網址帶 resetToken（重設連結格式 <app>/?resetToken=<token>）→ 顯示重設密碼畫面。
  // token 僅存在元件 state / props，不寫入任何儲存區；重設完成或返回登入時由 exitReset 清掉網址 query。
  const [resetToken, setResetToken] = useState<string | null>(() =>
    !PORTFOLIO && API_BASE_URL ? new URLSearchParams(window.location.search).get('resetToken') : null,
  );

  // MCP OAuth：Claude 把瀏覽器帶到 <app>/oauth/authorize?...（main.tsx 在網址同步前讀出）。
  // 未登入先顯示登入，登入後顯示同意頁；參數只存在元件 state，同意或拒絕後整頁導回 Claude，返回 Keel 時清掉網址。
  const [oauthRequest, setOAuthRequest] = useState<OAuthRequest | null>(initialOAuthRequest);

  const exitReset = () => {
    window.history.replaceState(null, '', window.location.pathname);
    setResetToken(null);
  };

  const exitOAuth = () => {
    window.history.replaceState(null, '', '/');
    setOAuthRequest(null);
  };

  if (!isAuthenticated) {
    if (PORTFOLIO) return <PortfolioLogin />;
    if (resetToken) {
      return <ResetPasswordCard token={resetToken} onExit={exitReset} />;
    }
    return <LoginCard />;
  }

  if (!PORTFOLIO && oauthRequest) {
    return <OAuthConsentCard request={oauthRequest} onExit={exitOAuth} />;
  }

  return <AccountSession />;
}

function AccountSession() {
  const { t } = useTranslation();
  const logout = useAuthStore((s) => s.logout);
  const { ready, isError, refetch } = useInitialSettings();
  const client = useQueryClient();
  // 首頁、深連結與重新整理都讓畫面程式和設定同時下載。帳戶範圍仍等設定確認後才查詢。
  useEffect(() => {
    if (ready || isError || !canPrepareView()) return;
    const { journalPageTrade, dayPageDate, tab } = useUiStore.getState();
    const view = journalPageTrade ? JournalPage : dayPageDate ? DayPage : pages[tab];
    void view.preload(client);
  }, [client, isError, ready]);
  const fallback = useAuthStore((s) => s.storageFallback);
  const warned = useRef(false);
  useEffect(() => {
    if (ready && fallback && !warned.current) {
      warned.current = true;
      useToastStore.getState().show(t('login.storageFallback'));
    }
  }, [ready, fallback, t]);
  if (ready) return <DailyDraftProvider><Workspace /></DailyDraftProvider>;
  if (isError) {
    return <ErrorState onRetry={() => void refetch()} secondaryAction={{ icon: 'signOut', label: t('shell.logOut'), onClick: logout }} />;
  }
  return <LoadingState />;
}

function Workspace() {
  const { t, i18n } = useTranslation();
  const tab = useUiStore((s) => s.tab);
  const journalPageTrade = useUiStore((s) => s.journalPageTrade);
  const dayPageDate = useUiStore((s) => s.dayPageDate);
  const [calendarDate, setCalendarDate] = useState<string | null>(null);
  const addDate = useUiStore((s) => s.journalPageTrade ? null : s.dayPageDate ?? (
    s.tab === 'calendar' && calendarDate?.slice(0, 7) === s.calendarMonth ? calendarDate : null
  ));
  const openTradeModal = useUiStore((s) => s.openTradeModal);

  const contentRef = useRef<HTMLElement>(null);
  const returning = usePagePosition(contentRef, { tab, dayPageDate, journalPageTrade });
  const [savedTrade, setSavedTrade] = useState<Trade | null>(null);
  const dismissTrade = useCallback(() => setSavedTrade(null), []);
  const tradeList = tab === 'tradelog' && !dayPageDate && !journalPageTrade;
  useEffect(() => {
    if (!tradeList) dismissTrade();
  }, [tradeList, dismissTrade]);
  const quickAddTransaction = useRef<(() => void) | null>(null);
  const [transaction, setTransaction] = useState<{ editing: AccountTransaction | null; initialType?: TransactionType } | null>(null);
  const [savedTransaction, setSavedTransaction] = useState<AccountTransaction | null>(null);
  const dismissTransaction = useCallback(() => setSavedTransaction(null), []);
  const openTransaction = useCallback((editing: AccountTransaction | null, initialType?: TransactionType) => {
    dismissTransaction();
    setTransaction({ editing, initialType });
  }, [dismissTransaction]);
  const closeTransaction = () => setTransaction(null);
  const funding = !PORTFOLIO && tab === 'funding' && !dayPageDate && !journalPageTrade;
  useEffect(() => {
    if (tab !== 'funding') dismissTransaction();
  }, [tab, dismissTransaction]);
  const quickLabel = funding ? t('funding.addTitle') : t(PORTFOLIO ? 'portfolio.preview' : 'tradelog.newTrade');
  const home = tab === 'dashboard' && !journalPageTrade && !dayPageDate;
  const view = journalPageTrade ? JournalPage : dayPageDate ? DayPage : pages[tab];
  const next = home ? overviewActions : tradeList ? AddEditTradeModal : funding ? TransactionModal
    : view === CalendarPage ? DayPage
    : view === DayPage || view === JournalFeedPage || view === Reports ? reviewActions : null;
  const prepare = useViewPreparation(view, next, home ? overviewNavigation : navigation);
  const prepareTab = useCallback((key: TabKey) => prepare(pages[key]), [prepare]);
  const prepareForm = () => prepare(funding && TransactionModal ? TransactionModal : tradeEntry);
  const quickAction = home ? null : (
    <button
      type="button"
      className="app-fab"
      onPointerEnter={prepareForm}
      onFocus={prepareForm}
      onClick={() => {
        if (!funding) openTradeModal(null, addDate);
        else if (quickAddTransaction.current) quickAddTransaction.current();
        else openTransaction(null);
      }}
      aria-label={addDate
        ? t(PORTFOLIO ? 'portfolio.previewOn' : 'dayPage.addTrade', { date: fmtFullDate(addDate, toMetricsLang(i18n.language)) })
        : quickLabel}
    >
      <Icon name={PORTFOLIO ? 'calculate' : 'plus'} size={22} />
    </button>
  );

  return (
    <div className="app-shell" data-overview={home || undefined}>
      {/* 鍵盤第一站：跳過整串 Topbar 導覽直達主內容（平時視覺隱藏，focus 時浮出） */}
      <a href="#main-content" className="skip-link">
        {t('shell.skipToContent')}
      </a>
      <ToastViewport />
      <Topbar home={home} quickAction={quickAction} onIntent={prepareTab} />
      <main id="main-content" tabIndex={-1} className="page-container app-content" ref={contentRef}>
        <ListScope key={tab}>
          <ErrorBoundary
            variant="page"
            resetKeys={[tab, journalPageTrade, dayPageDate]}
            onLeave={() => window.location.reload()}
          >
            {journalPageTrade ? (
              <JournalPage trade={journalPageTrade} />
            ) : dayPageDate ? (
              <DayPage date={dayPageDate} />
            ) : (
              <>
                {tab === 'dashboard' && <Dashboard returning={returning} />}
                {tab === 'tradelog' && <TradeLog saved={savedTrade} dismissSaved={dismissTrade} />}
                {tab === 'calendar' && <CalendarPage onDayChange={setCalendarDate} />}
                {tab === 'journal' && <JournalFeedPage />}
                {tab === 'reports' && <Reports />}
                {FundingPage && tab === 'funding' && (
                  <FundingPage quickAddRef={quickAddTransaction} onOpen={openTransaction} saved={savedTransaction} dismissSaved={dismissTransaction} />
                )}
                {tab === 'settings' && <Settings />}
              </>
            )}
          </ErrorBoundary>
        </ListScope>
      </main>

      {TransactionModal && transaction && (
        <ErrorBoundary variant="overlay" onLeave={closeTransaction}>
          <TransactionModal open editing={transaction.editing} initialType={transaction.initialType}
            onClose={closeTransaction} onSaved={setSavedTransaction} />
        </ErrorBoundary>
      )}

      <Editors onSaved={tradeList ? setSavedTrade : undefined} dismissSaved={dismissTrade} />
    </div>
  );
}

// 開關編輯器不需要重新建立導覽列、帳戶選單與整個工作區。
function Editors({ onSaved, dismissSaved }: { onSaved?: (trade: Trade) => void; dismissSaved: () => void }) {
  const dailySummaryDate = useUiStore((s) => s.dailySummaryDate);
  const closeDailySummary = useUiStore((s) => s.closeDailySummary);
  const tradeModalOpen = useUiStore((s) => s.tradeModalOpen);
  const tradeModalFocus = useUiStore((s) => s.tradeModalFocus);
  const tradeModalDate = useUiStore((s) => s.tradeModalDate);
  const tradeModalEditing = useUiStore((s) => s.tradeModalEditing);
  const closeTradeModal = useUiStore((s) => s.closeTradeModal);
  const journalModal = useUiStore((s) => s.journalModal);
  const closeJournalModal = useUiStore((s) => s.closeJournalModal);
  const showDaily = useUiStore((s) => s.journalPageTrade === null);
  useEffect(() => {
    if (tradeModalOpen) dismissSaved();
  }, [tradeModalOpen, dismissSaved]);

  return (
    <>
      {dailySummaryDate && (
        <ErrorBoundary variant="overlay" resetKeys={[dailySummaryDate]} onLeave={closeDailySummary}>
          {/* 切進整頁筆記時只隱藏表單，不卸載，回來時保留草稿。 */}
          <DailySummaryEditor open={showDaily} date={dailySummaryDate} onClose={closeDailySummary} />
        </ErrorBoundary>
      )}
      {tradeModalOpen && (
        <ErrorBoundary variant="overlay" resetKeys={[tradeModalEditing]} onLeave={closeTradeModal}>
          <AddEditTradeModal open editing={tradeModalEditing} initialDate={tradeModalDate}
            initialFocus={tradeModalFocus} onClose={closeTradeModal}
            onSaved={onSaved} />
        </ErrorBoundary>
      )}
      {journalModal && (
        <ErrorBoundary variant="overlay" resetKeys={[journalModal]} onLeave={closeJournalModal}>
          <JournalModal open onClose={closeJournalModal} trade={journalModal.trade} startWriting={journalModal.focus === 'notes'} />
        </ErrorBoundary>
      )}
    </>
  );
}
