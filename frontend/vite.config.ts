import { defineConfig, type Plugin } from 'vite';
import { readFile } from 'node:fs/promises';
import react from '@vitejs/plugin-react';
import type { GetManualChunk, OutputBundle } from 'rollup';
import { fileURLToPath, URL } from 'node:url';

// 依實際靜態相依關係合併跨頁共用的小模組。登入頁不帶圖表，單一分頁或表單仍獨立載入。
function groupViews({ getModuleIds, getModuleInfo }: Parameters<GetManualChunk>[1]) {
  const ids = [...getModuleIds()];
  const dependencies = (roots: string[]) => {
    const found = new Set(roots);
    for (const id of found) {
      for (const child of getModuleInfo(id)?.importedIds ?? []) found.add(child);
    }
    return found;
  };
  const shell = dependencies(ids.filter(id => getModuleInfo(id)?.isEntry));
  const charts = dependencies(ids.filter(id => id.includes('/node_modules/recharts/')));
  const consumers = new Map<string, string[]>();
  for (const view of ids) {
    if (shell.has(view) || !view.includes('/src/pages/') || !getModuleInfo(view)?.dynamicImporters.length) continue;
    for (const id of dependencies([view])) {
      if (!shell.has(id)) consumers.set(id, [...(consumers.get(id) ?? []), view]);
    }
  }

  const groups = new Map<string, string>();
  for (const id of shell) groups.set(id, 'shell');
  for (const [id, views] of consumers) {
    if (views.length < 2) continue;
    const overview = views.some(view => view.endsWith('/dashboard/Dashboard.tsx'));
    groups.set(id, charts.has(id) ? 'charts' : overview ? 'notebook' : 'controls');
  }
  return groups;
}

function viewChunks(): GetManualChunk {
  let groups: Map<string, string> | undefined;
  return (id, modules) => {
    groups ??= groupViews(modules);
    return groups.get(id);
  };
}

// 已有登入紀錄且直接開啟內頁時，讓瀏覽器與入口並行下載該頁的靜態檔。
// 僅查詢儲存鍵是否存在。授權、實際載入及取得資料仍由 React 工作階段處理。
function routeHints(bundle: OutputBundle) {
  const routes: Record<string, string> = {
    TradeLog: '/trades', FundingPage: '/funding', CalendarPage: '/calendar',
    JournalFeedPage: '/journal', Reports: '/reports', Allocation: '/reports', Settings: '/settings', PortfolioSettings: '/settings', DayPage: '/day',
  };
  const hints: Record<string, string[]> = {};
  for (const part of Object.values(bundle)) {
    if (part.type !== 'chunk' || !part.isDynamicEntry || !Object.hasOwn(routes, part.name)) continue;
    const files = new Set([part.fileName]);
    for (const path of files) {
      const chunk = bundle[path];
      if (chunk?.type !== 'chunk') continue;
      for (const dep of chunk.imports) {
        const imported = bundle[dep];
        if (imported?.type === 'chunk' && !imported.isEntry) files.add(dep);
      }
      for (const css of chunk.viteMetadata?.importedCss ?? []) files.add(css);
    }
    hints[routes[part.name]] = [...files];
  }
  return `(() => {
    const path = location.pathname;
    const files = ${JSON.stringify(hints)}[path.startsWith('/day/') ? '/day' : path];
    const net = navigator.connection;
    if (!files || document.hidden || !navigator.onLine || net?.saveData || net?.effectiveType?.includes('2g')) return;
    try {
      if (!('chi_auth_user' in sessionStorage || 'chi_auth_user' in localStorage)) return;
    } catch { return; }
    for (const file of files) {
      const hint = document.createElement('link');
      hint.rel = file.endsWith('.css') ? 'preload' : 'modulepreload';
      if (hint.rel === 'preload') hint.as = 'style';
      hint.crossOrigin = '';
      hint.href = '/' + file;
      document.head.appendChild(hint);
    }
  })();`;
}

// 保留首次繪製前同步執行的外部腳本。建置時合併並加上內容雜湊，重訪不必再等兩次驗證。
function startupScripts(): Plugin {
  return {
    name: 'keel-startup-scripts',
    apply: 'build',
    enforce: 'post',
    async generateBundle(_, bundle) {
      const index = bundle['index.html'];
      if (index?.type !== 'asset' || typeof index.source !== 'string') return;
      const names = ['theme-init.js', 'ios-viewport.js'];
      const tags = names.map(name => `<script src="/${name}"></script>`);
      const html = index.source;
      if (!tags.every(tag => html.includes(tag))) return;
      const scripts = await Promise.all(names.map(name => {
        const path = fileURLToPath(new URL('./public/' + name, import.meta.url));
        this.addWatchFile(path);
        return readFile(path, 'utf8');
      }));
      const asset = this.emitFile({ type: 'asset', name: 'startup.js', source: [...scripts, routeHints(bundle)].join('\n;\n') });
      index.source = html.replace(tags[0], `<script src="/${this.getFileName(asset)}"></script>`).replace(tags[1], '');
    },
  };
}

export default defineConfig({
  plugins: [react(), startupScripts()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    rollupOptions: {
      output: { manualChunks: viewChunks(), onlyExplicitManualChunks: true },
    },
  },
  server: {
    port: 5173,
  },
});
