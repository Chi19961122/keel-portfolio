import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './i18n';
import './styles/globals.css';
import { App } from './app/App';
import { useUiStore } from './store/uiStore';
import { useAuthStore } from './store/authStore';
import { API_BASE_URL, PORTFOLIO } from './lib/apiConfig';
import { accountPreferences } from './features/settings/accountPreferences';
import { useToastStore } from './store/toastStore';
import { createUrlSync } from './lib/urlSync';
import { readOAuthRequest } from './lib/oauthRequest';

const queryClient = new QueryClient();

// MCP OAuth 授權頁（<app>/oauth/authorize?...）必須在網址同步層啟動前讀出：
// 已登入時同步層會把不認得的路徑收斂成首頁，參數就不見了。
const oauthRequest = !PORTFOLIO && API_BASE_URL ? readOAuthRequest(window.location.pathname, window.location.search) : null;

// 網址同步層必須在首次渲染前建立：已登入時先同步 hydrate、再訂閱 store，然後才 render
// （不先畫出 Dashboard 再跳頁，也不會錯過子元件 effect 造成的 store 變動）。
const urlSync = createUrlSync({
  history: window.history,
  location: window.location,
  ui: {
    getState: () => useUiStore.getState(),
    subscribe: (listener) => useUiStore.subscribe(listener),
    applyRoute: (route) => useUiStore.getState().applyRoute(route),
    resetPageState: () => useUiStore.getState().resetPageState(),
  },
  auth: {
    isAuthenticated: () => useAuthStore.getState().isAuthenticated,
    subscribe: (listener) =>
      useAuthStore.subscribe((state, prev) => {
        if (state.isAuthenticated === prev.isAuthenticated) return;
        // 設定、筆記與報表查詢不得沿用上一位使用者的快取。
        if (!state.isAuthenticated) {
          queryClient.clear();
          useToastStore.setState({ messages: [] });
          // mock 只有一個共用資料集，切換模擬身分時清除上一人的選取。
          if (!API_BASE_URL) accountPreferences()?.clear();
        }
        listener(state.isAuthenticated);
      }),
  },
});
urlSync.start();
window.addEventListener('popstate', () => urlSync.handlePopState());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App oauthRequest={oauthRequest} />
    </QueryClientProvider>
  </StrictMode>,
);
