import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { read, rebase } from './readModels.mjs';

const source = JSON.parse(await readFile(new URL('./data.json', import.meta.url), 'utf8'));
for (const date of [new Date(2031, 0, 1), new Date(2032, 1, 29), new Date(2032, 0, 4)]) {
  const data = rebase(source, date);
  const { trades, journals, daily } = data;
  assert.equal(trades.length, 160);
  assert.equal(new Set(trades.map(t => t.date)).size, 60);
  assert(trades.every(t => ![0, 6].includes(new Date(t.date).getUTCDay())));
  assert(trades.every(t => Date.parse(t.closedAt) - Date.parse(t.openedAt) === t.holdingMinutes * 60_000));
  assert(journals.every(j => trades.find(t => t.id === j.tradeId)?.date === j.date));
  assert(daily.every(d => trades.some(t => t.date === d.entryDate)));
  assert.equal((await read(data, '/api/trades?accountIds=demo-atlas').json()).length, 100);
  assert.equal((await read(data, '/api/trades?accountIds=demo-orbit').json()).length, 60);
  assert.equal((await read(data, '/api/trades?accountIds=demo-atlas&accountIds=demo-orbit').json()).length, 160);
  assert.equal((await read(data, '/api/journal/trades/' + journals[0].tradeId).json()).tradeId, journals[0].tradeId);
  assert.equal((await read(data, '/api/journal/daily/' + daily[0].entryDate).json()).mood, daily[0].mood);
  assert.equal((await read(data, '/api/settings').json()).platforms.length, 2);
  assert.equal(read(data, '/api/journal/daily/1998-01-01').status, 404);
  assert.equal(read(data, '/api/settings', 'PUT').status, 403);
  assert.equal(read(data, '/api/auth/login', 'POST').status, 403);
  assert.equal(read(data, '/api/users').status, 404);
  assert.equal(read(data, 'https://other.example/api/settings').status, 403);
}
console.log('Snapshot checks passed across a year boundary, leap day and weekend.');
