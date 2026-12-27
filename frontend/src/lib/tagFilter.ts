import { tradeGroup } from './strategy';
import type { Trade } from '@/types/trade';

/** 篩選列直接顯示的標籤數上限；超過的收進「More」下拉。 */
export const MAX_VISIBLE_TAGS = 8;

/**
 * 篩選列用的標籤：只列「目前載入的交易實際用到的標籤」（設定裡存在但沒人用的標籤不列），
 * 市場事件與來源分組，不佔策略名額。各組依使用筆數由多到少排序（同數依字母），前 `maxVisible` 個直接顯示，其餘進 `overflow`。
 * 同一筆交易重複出現的同名標籤只算一次。換帳戶或刪除最後一筆後仍保留目前條件，避免查無結果卻無從得知原因。
 */
export function buildTagFilterOptions(
  trades: Pick<Trade, 'tags'>[],
  maxVisible: number = MAX_VISIBLE_TAGS,
  selected = '',
) {
  const counts = new Map<string, number>();
  for (const tr of trades) {
    for (const tag of new Set(tr.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  const ranked = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tag]) => tag);
  if (selected && !counts.has(selected)) ranked.unshift(selected);
  const groups = { strategy: [] as string[], market: [] as string[], source: [] as string[] };
  for (const key of ranked) groups[tradeGroup(key)].push(key);
  return {
    visible: groups.strategy.slice(0, maxVisible), overflow: groups.strategy.slice(maxVisible),
    market: groups.market, source: groups.source,
  };
}
