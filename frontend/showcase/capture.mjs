// Only read the newly seeded LOCAL public demo. Never write the session or headers to disk.
import assert from 'node:assert/strict';
import { rebase } from './readModels.mjs';
import { writeFile } from 'node:fs/promises';
const port = Number(process.env.KEEL_PORT ?? 3000);
assert(Number.isInteger(port) && port >= 1024 && port < 65536);
const origin = 'http://127.0.0.1:' + port;
const email = 'demo@keel.example';
const login = await fetch(origin + '/api/auth/login', {
  method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
  headers: { 'Content-Type': 'application/json', Origin: origin },
  body: JSON.stringify({ email, password: 'KeelDemo2026!' }),
});
assert.equal(login.status, 200);
const { user, token } = await login.json();
assert.equal(user.email, email);
assert.equal(user.isAdmin, false);
const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url'));
assert.equal(payload.demo, 'true');
const get = async path => {
  const res = await fetch(origin + '/api/' + path, {
    redirect: 'error', headers: { Authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(res.status, 200, path);
  return res.json();
};
const settings = await get('settings');
const ids = ['demo-atlas', 'demo-orbit'];
assert.deepEqual(settings.platforms.flatMap(p => p.accounts.map(a => a.id)).sort(), ids);
const trades = await get('trades?accountIds=demo-atlas&accountIds=demo-orbit');
const journals = await get('journal/trades');
const daily = await get('journal/daily');
const instruments = await get('instruments');
assert.deepEqual([trades.length, journals.length, daily.length, instruments.length], [160, 22, 10, 6]);
assert(trades.every(t => ids.includes(t.accountId)));
assert(journals.every(j => trades.some(t => t.id === j.tradeId && t.accountId === j.accountId)));
for (const entry of [...journals, ...daily]) {
  assert.equal(entry.screenshotCount, 0);
  assert.equal(entry.noteTruncated, false);
  assert(!/[<>&]/.test(entry.noteSnippet));
}
// Use a fixed anchor in source control. Dates are projected to the reader's week on load.
const snapshot = rebase({ settings, instruments, trades, journals, daily }, new Date(2026, 11, 25));
const json = JSON.stringify(snapshot, null, 2);
assert(!json.includes(token) && !/password|token|[\w.+-]+@|https?:\/\//i.test(json));
await writeFile(new URL('./data.json', import.meta.url), json + '\n');
console.log('Captured only the fictional read models and verified record counts.');
