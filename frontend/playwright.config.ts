import { defineConfig, devices } from '@playwright/test';

// E2E 冒煙測試設定（mock 模式）。
// 專用連接埠 5199：避開使用者手開的 dev server（5173）與本機其他專案常佔用的 5174/5175 一帶。
// 重點：mock 模式＝**不設** VITE_API_BASE_URL；使用者 shell 可能殘留該變數，
// 因此明確在 webServer.env 覆寫為空字串，確保 dev server 走本地 seeded 假資料。
const PORT = 5199;
const BASE_URL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  timeout: process.env.CI ? 90_000 : 60_000,
  expect: { timeout: process.env.CI ? 20_000 : 10_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'list',
  use: {
    baseURL: BASE_URL,
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: `npm run dev:reference -- --port ${PORT} --strictPort`,
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 120_000,
    // mock 模式：清掉可能殘留的 VITE_API_BASE_URL，強制走本地假資料。
    env: {
      VITE_API_BASE_URL: '',
      VITE_PORTFOLIO: 'false',
    },
  },
});
