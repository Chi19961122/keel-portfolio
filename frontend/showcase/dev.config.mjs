import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { alias } from './aliases.mjs';

// npm run dev opens the same read-only, in-browser example as the public site.
export default defineConfig({
  envFile: false,
  plugins: [react()],
  define: {
    'import.meta.env.VITE_STATIC_DEMO': JSON.stringify('true'),
    'import.meta.env.VITE_PORTFOLIO': JSON.stringify('true'),
    'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/'),
  },
  resolve: { alias },
});
