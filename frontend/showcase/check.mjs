import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { read, rebase } from './readModels.mjs';

const source = JSON.parse(await readFile(new URL('./data.json', import.meta.url), 'utf8'));
const funds = JSON.parse(await readFile(new URL('../src/lib/etfs.json', import.meta.url), 'utf8'));
assert.deepEqual(source.instruments.map(f => f.symbol).sort(), funds.map(f => f.symbol).sort());
assert.equal(source.instruments.length, 6);
assert.equal(source.journals.length, 22);
assert.equal(source.daily.length, 10);
assert.equal(new Set(source.trades.map(t => t.sym)).size, 6);
for (const t of source.trades) {
  assert.equal(t.exit, funds.find(f => f.symbol === t.sym)?.price);
  assert.equal(t.side, 'Long');
  assert.equal(t.charges, 1);
  assert(Number.isInteger(t.qty) && t.qty > 0 && t.entry > 0);
  assert.equal(Math.round(t.pnl * 100), (Math.round(t.exit * 100) - Math.round(t.entry * 100)) * t.qty - 100);
  assert.equal(t.tags.length, 1);
  assert(['dca', 'rebalance', 'reinvest', 'top-up'].includes(t.tags[0]));
}
for (const date of [new Date(2031, 0, 1), new Date(2032, 1, 29), new Date(2032, 0, 4)]) {
  const data = rebase(source, date);
  const { trades, journals, daily } = data;
  assert.equal(trades.length, 160);
  assert.equal(new Set(trades.map(t => t.date)).size, 60);
  assert(trades.every(t => ![0, 6].includes(new Date(t.date).getUTCDay())));
  const dates = [...new Set(trades.map(t => t.date))].sort();
  const end = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  assert(Date.parse(dates.at(-1)) <= end && end - Date.parse(dates.at(-1)) <= 2 * 86400000);
  assert(dates.slice(1).every((d, i) => Date.parse(d) - Date.parse(dates[i]) === 7 * 86400000));
  assert(trades.every(t => t.closedAt === null && t.holdingMinutes === null && t.openedAt.slice(0, 10) === t.date));
  assert(data.settings.platforms.every(p => p.accounts.every(a => a.openedOn === dates[0])));
  assert(daily.some(d => d.entryDate === dates.at(-1) && d.noteSnippet.includes('定期定額')));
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
  assert.equal(read(data, '/api/trades/average-loss').status, 404);
  assert.equal(read(data, 'https://other.example/api/settings').status, 403);
}
console.log('Snapshot checks passed across a year boundary, leap day and weekend.');
