export const strategies = ['breakout', 'retest', 'trend', 'reversal', 'range', 'false-breakout'];
export const events = ['news', 'earnings'];
export const tradeGroups = {
  strategy: { title: 'tradelog.colTags', icon: 'tags', filter: 'tradelog.filterByTag' },
  market: { title: 'gallery.market', icon: 'calendar', filter: 'tradelog.filterByEvent' },
  source: { title: 'gallery.source', icon: 'pencil', filter: 'tradelog.filterBySource' },
} as const;
export const tradeGroup = (id: string) => id === 'manual' ? 'source' : events.includes(id) ? 'market' : 'strategy';
export const isStrategy = (id: string) => tradeGroup(id) === 'strategy';
const builtins = new Set([...strategies, ...events, 'manual', 'gap', 'dca', 'rebalance', 'reinvest', 'top-up']);

// 顯示名稱與歷史交易、匯出檔及篩選使用的鍵分開。自訂字串不拿來查翻譯。
export function strategyLabel(id: string, t: (key: string) => string): string {
  return builtins.has(id) ? t('strategies.' + id) : id;
}

export function rankStrategies(list: string[], trades: { tags: string[] }[]) {
  const usage = new Map<string, number>();
  for (const trade of trades) for (const key of new Set(trade.tags)) {
    usage.set(key, (usage.get(key) ?? 0) + 1);
  }
  return [...new Set(list)].filter(isStrategy).sort((a, b) => (usage.get(b) ?? 0) - (usage.get(a) ?? 0));
}

// 編輯舊交易時，保留其他策略、市場事件與原始來源的位置。
export function mergeStrategies(original: string[], next: string[], market: string[]) {
  const values = new Set([...next.filter(Boolean), ...market]);
  if (original.includes('manual')) values.add('manual');
  // 主策略在原本的欄位替換，避免重開表單時把舊的次要策略誤認為主策略。
  const first = original.findIndex(isStrategy);
  const kept = original.map((key, index) => index === first && next[0] ? next[0] : key);
  return [...new Set([...kept.filter(k => values.has(k)), ...values])];
}
