// Transform the synthetic source dates to the latest 60 weekdays. All calculations stay local.
export function rebase(data, now = new Date()) {
  const dates = [...new Set(data.trades.map(t => t.date))].sort().reverse();
  const mapped = new Map();
  const day = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  for (const date of dates) {
    while ([0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() - 1);
    mapped.set(date, day.toISOString().slice(0, 10));
    day.setUTCDate(day.getUTCDate() - 1);
  }
  const shift = Date.parse(mapped.get(dates[0])) - Date.parse(dates[0]);
  const settings = structuredClone(data.settings);
  for (const platform of settings.platforms) {
    for (const account of platform.accounts) {
      account.openedOn = new Date(Date.parse(account.openedOn) + shift).toISOString().slice(0, 10);
    }
  }
  const trades = data.trades.map(t => {
    const date = mapped.get(t.date);
    const offset = Date.parse(date) - Date.parse(t.date);
    const instant = value => value && new Date(Date.parse(value) + offset).toISOString();
    return { ...t, date, openedAt: instant(t.openedAt), closedAt: instant(t.closedAt) };
  });
  const daily = data.daily.map(d => ({ ...d, entryDate: mapped.get(d.entryDate) }));
  const journals = data.journals.map(j => ({ ...j, date: mapped.get(j.date) }));
  return { ...data, settings, trades, daily, journals };
}

// Keep the same view-model contract as the read-only API. There is no network fallback.
export function read(data, path, method = 'GET') {
  const url = new URL(path, 'https://keel.example');
  if (method !== 'GET' || url.origin !== 'https://keel.example') return new Response(null, { status: 403 });
  const route = url.pathname;
  switch (route) {
    case '/api/settings': return Response.json(data.settings);
    case '/api/instruments': return Response.json(data.instruments);
    case '/api/trades': {
      const ids = url.searchParams.getAll('accountIds');
      return Response.json(data.trades.filter(t => ids.includes(t.accountId)));
    }
    case '/api/trades/average-loss': return Response.json(data.loss);
    case '/api/journal/trades': return Response.json(data.journals);
    case '/api/journal/daily': return Response.json(data.daily);
    // Every note is complete in the list model. The generator enforces this.
    case '/api/journal/text/trades':
    case '/api/journal/text/daily': return Response.json({});
  }
  const trade = data.journals.find(j => route === '/api/journal/trades/' + j.tradeId);
  if (trade) {
    const { tradeId, emotions, mistakes, noteSnippet } = trade;
    return Response.json({ tradeId, emotions, mistakes, notes: '<p>' + noteSnippet + '</p>' });
  }
  const day = data.daily.find(d => route === '/api/journal/daily/' + d.entryDate);
  if (day) {
    const { entryDate, mood, noteSnippet } = day;
    return Response.json({ entryDate, mood, notes: '<p>' + noteSnippet + '</p>' });
  }
  return new Response(null, { status: 404 });
}
