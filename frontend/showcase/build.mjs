// This is a separate static distribution. None of these adapters enter the Fly Docker context.
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { readFile, writeFile, copyFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { alias } from './aliases.mjs';
const local = name => fileURLToPath(new URL(name, import.meta.url));
const output = local('../dist-showcase/');
await build({
  root: local('../'), envFile: false, configFile: false, mode: 'showcase',
  plugins: [react()],
  define: {
    'import.meta.env.VITE_STATIC_DEMO': JSON.stringify('true'),
    'import.meta.env.VITE_PORTFOLIO': JSON.stringify('true'),
    'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/'),
  },
  resolve: { alias },
  build: { outDir: output, sourcemap: false, emptyOutDir: true },
});
const html = await readFile(output + 'index.html', 'utf8');
assert(html.includes('<meta charset="UTF-8"'));
const policy = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";
await writeFile(output + 'index.html', html.replace('<head>', '<head>\n    <meta http-equiv="Content-Security-Policy" content="' + policy + '" />\n    <meta name="referrer" content="no-referrer" />'));
await copyFile(local('../../LICENSE'), output + 'LICENSE.txt');
