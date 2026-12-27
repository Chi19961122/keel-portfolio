import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { alias } from './aliases.mjs';

export default defineConfig({
  root: fileURLToPath(new URL('../', import.meta.url)),
  resolve: { alias },
  test: {
    environment: 'jsdom',
    setupFiles: ['./scripts/vitest.setup.ts'],
    include: ['showcase/app.test.mjs'],
    env: { VITE_STATIC_DEMO: 'true', VITE_API_BASE_URL: '/', VITE_PORTFOLIO: 'true' },
    testTimeout: 60000,
  },
});
