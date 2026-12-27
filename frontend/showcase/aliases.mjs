import { fileURLToPath } from 'node:url';

const local = name => fileURLToPath(new URL(name, import.meta.url));

// The published build and the offline integration test use exactly the same adapters.
export const alias = [
  { find: /^(@|\.)\/store\/authStore$/, replacement: local('session.mjs') },
  { find: '@/lib/apiClient', replacement: local('client.mjs') },
  { find: './lib/urlSync', replacement: local('navigation.mjs') },
  { find: '@', replacement: local('../src') },
];
