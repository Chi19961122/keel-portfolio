import { expect, it } from 'vitest';
import { mergeStrategies, rankStrategies, strategyLabel } from './strategy';

it('常用策略排前，次數相同則保留設定順序，每筆最多計一次', () => {
  expect(rankStrategies(['trend', 'range', 'news', 'manual', 'earnings', 'My Setup'], [
    { tags: ['My Setup', 'trend', 'trend'] }, { tags: ['My Setup', 'news'] },
  ])).toEqual(['My Setup', 'trend', 'range']);
});
it('只翻譯內建鍵值，策略與市場事件獨立，保留舊來源', () => {
  expect(strategyLabel('breakout', k => '譯' + k)).toBe('譯strategies.breakout');
  expect(strategyLabel('My Setup', () => '翻譯')).toBe('My Setup');
  expect(mergeStrategies(['news', 'manual', 'trend', 'My Setup'], ['My Setup', 'range'], ['earnings']))
    .toEqual(['manual', 'My Setup', 'range', 'earnings']);
  expect(mergeStrategies([], [], [])).toEqual([]);
  const tags = ['news', 'trend', 'manual', 'Review'];
  expect(mergeStrategies(tags, ['range', 'Review'], ['news'])).toEqual(['news', 'range', 'manual', 'Review']);
  expect(mergeStrategies(tags, ['', 'Review'], ['news'])).toEqual(['news', 'manual', 'Review']);
});
