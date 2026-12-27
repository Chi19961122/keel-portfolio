// Local smoke checks for the exact image to be published. Never point this at a public service.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.KEEL_PORT || 3000);
assert(Number.isInteger(port) && port >= 1024 && port < 65536);
const base = 'http://127.0.0.1:' + port;
let ready = false;
for (let i = 0; i < 90; i++) {
  try {
    const res = await fetch(base + '/health', { signal: AbortSignal.timeout(3000) });
    ready = res.ok && await res.text() === 'ok';
    if (ready) break;
  } catch { /* Bootstrap may still be creating the temporary database. */ }
  await delay(1000);
}
assert(ready, 'Container did not become ready');

const session = {};
async function request(path, status, options = {}) {
  const response = await fetch(base + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    ...options,
    headers: { ...session, ...options.headers },
  });
  assert.equal(response.status, status, options.method + ' ' + path);
  if (status === 200 && path.startsWith('/api/')) {
    const maxKiB = path.startsWith('/api/trades?') ? 128 : path.startsWith('/api/journal/') ? 32 : 8;
    const size = (await response.clone().arrayBuffer()).byteLength;
    assert(size <= maxKiB * 1024, path + ' response is larger than its transfer reservation');
    console.log(path.split('?')[0], size, 'bytes');
  }
  return response;
}

const home = await request('/', 200);
assert.match(home.headers.get('content-security-policy'), /script-src 'self';/);
assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'none'/);
assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
assert.equal(home.headers.has('server'), false);
assert.match(await home.text(), /Keel/);
await request('/api/settings', 401);
await request('/api/trades?accountIds=unknown', 400);
await request('/api/auth/register', 403, { method: 'POST' });
await request('/api/auth/login', 415, { method: 'POST', body: 'invalid' });
await request('/api/auth/login', 403, { method: 'POST', headers: { Origin: 'https://other.example' } });
await request('/api/auth/login', 413, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note: 'a'.repeat(1024) }),
});
const login = await request('/api/auth/login', 200, {
  method: 'POST',
  headers: { Origin: base, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'demo@keel.example', password: 'KeelDemo2026!', remember: true }),
});
assert.equal(login.headers.get('cache-control'), 'no-store');
const { user, token } = await login.json();
assert.equal(user.email, 'demo@keel.example');
assert.equal(user.isAdmin, false);
const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url'));
assert.equal(claims.demo, 'true');
assert.equal(claims.rem, 'false');
assert.equal(claims.admin, 'false');
assert(claims.exp <= Date.now() / 1000 + 1801);
session.Authorization = 'Bearer ' + token;

const get = async path => (await request(path, 200)).json();
const accounts = (await get('/api/settings')).platforms.flatMap(p => p.accounts.map(a => a.id)).sort();
assert.deepEqual(accounts, ['demo-atlas', 'demo-orbit']);
const query = '?' + new URLSearchParams(accounts.map(id => ['accountIds', id]));
const trades = await get('/api/trades' + query);
assert.equal(trades.length, 160);
assert(Buffer.byteLength(JSON.stringify(trades)) <= 128 * 1024, 'Adjust the transfer budget before publishing');
const funds = ['0050', '0056', '006208', '00692', '00713', '00878'];
assert.deepEqual((await get('/api/instruments')).map(t => t.symbol).sort(), funds);
assert.deepEqual([...new Set(trades.map(t => t.sym))].sort(), funds);
assert.equal(new Set(trades.map(t => t.date)).size, 60);
assert(trades.every(t => t.side === 'Long' && t.qty > 0 && t.charges === 1 && t.closedAt === null));
const journal = await get('/api/journal/trades');
const daily = await get('/api/journal/daily');
assert.equal(journal.length, 22);
assert.equal(daily.length, 10);
await get('/api/journal/trades/' + journal[0].tradeId);
await get('/api/journal/daily/' + daily[0].entryDate);
await request('/api/trades/average-loss', 404);
await get('/api/journal/text/trades' + query);
await get('/api/journal/text/daily');
await request('/api/auth/refresh', 200, { method: 'POST' });
for (const path of ['/api/users', '/api/export', '/api/tokens', '/oauth/authorize', '/mcp', '/swagger', '/funding']) {
  await request(path, 404);
}
for (const [method, path] of [['POST', '/api/trades/import'], ['POST', '/mcp'], ['DELETE', '/api/trades/1'], ['PUT', '/api/settings/discipline']]) {
  await request(path, 403, { method });
}
assert.deepEqual(await get('/api/trades' + query), trades);
for (const route of ['/trades', '/reports', '/settings', '/journal', '/calendar', '/day/' + daily[0].entryDate]) {
  assert.match(await (await request(route, 200)).text(), /Keel/);
}
console.log('Container smoke checks passed. 1 read-only account, 2 portfolios, 160 ETF purchases, 22 notes, 10 daily reviews.');
