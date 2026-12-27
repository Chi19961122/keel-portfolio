import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';

// 預設 node 環境跑純函式單元測試（`*.test.ts`，lib/ 計算邏輯）。
// 需要 render 元件的測試（`*.test.tsx`，例如 ErrorBoundary）在檔案第一行加
// `// @vitest-environment jsdom` 逐檔切換——vitest 4 的 environmentMatchGlobs 在本機
// Windows 路徑（反斜線）下比對不到 glob，逐檔 docblock 才是實際有效、可驗證的做法。
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    setupFiles: ['./scripts/vitest.setup.ts'],
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    // 測試一律跑 mock 模式（不打 API）。本機若有 `.env.local` 設了 VITE_API_BASE_URL 去接真後端，
    // 不能讓它滲進測試——測試的預設假設是「未設定 API 基底 URL」。
    env: { VITE_API_BASE_URL: '', VITE_PORTFOLIO: 'false' },
  },
});
