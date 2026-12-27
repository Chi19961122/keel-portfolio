import { describe, expect, it } from 'vitest';
import { buildTagFilterOptions } from './tagFilter';

const t = (...tags: string[]) => ({ tags });

describe('buildTagFilterOptions', () => {
  it('只列實際用到的標籤，依使用筆數由多到少、同數依字母', () => {
    const r = buildTagFilterOptions([t('b', 'a'), t('b'), t('c'), t('a', 'b'), t()]);
    expect(r.visible).toEqual(['b', 'a', 'c']);
    expect(r.overflow).toEqual([]);
  });

  it('同一筆交易重複的同名標籤只算一次', () => {
    const r = buildTagFilterOptions([t('x', 'x', 'x'), t('y'), t('y')]);
    expect(r.visible).toEqual(['y', 'x']);
  });

  it('切換帳戶後保留已選但查無結果的標籤，清除後移除，不重複也不超出上限', () => {
    const trades = [t('a', 'b', 'c')];
    expect(buildTagFilterOptions(trades, 2, 'missing')).toEqual({ market: [], source: [], visible: ['missing', 'a'], overflow: ['b', 'c'] });
    expect(buildTagFilterOptions(trades, 2, 'c')).toEqual({ market: [], source: [], visible: ['a', 'b'], overflow: ['c'] });
    expect(buildTagFilterOptions(trades, 2, '')).toEqual({ market: [], source: [], visible: ['a', 'b'], overflow: ['c'] });
    expect(buildTagFilterOptions([], 2, 'missing')).toEqual({ market: [], source: [], visible: ['missing'], overflow: [] });
  });

  it('市場事件及來源不佔策略的名額，換帳戶後仍可清掉來源', () => {
    const trades = [t('news', 'trend', 'manual'), t('manual', 'news', 'retest', 'earnings')];
    expect(buildTagFilterOptions(trades, 1)).toEqual({
      visible: ['retest'], overflow: ['trend'], market: ['news', 'earnings'], source: ['manual'],
    });
    expect(buildTagFilterOptions([], 1, 'manual').source).toEqual(['manual']);
  });

  it('沒有交易或沒有標籤時回空', () => {
    expect(buildTagFilterOptions([])).toEqual({ market: [], source: [], visible: [], overflow: [] });
    expect(buildTagFilterOptions([t()])).toEqual({ market: [], source: [], visible: [], overflow: [] });
  });

  it('超過 8 個：前 8 個直接顯示，其餘進 overflow（維持排序）', () => {
    const names = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9', 't10'];
    // t1 用 10 次、t2 用 9 次…… t10 用 1 次
    const trades = names.flatMap((n, i) => Array.from({ length: 10 - i }, () => t(n)));
    const r = buildTagFilterOptions(trades);
    expect(r.visible).toEqual(names.slice(0, 8));
    expect(r.overflow).toEqual(['t9', 't10']);
  });

  it('剛好 8 個不產生 overflow；maxVisible 可覆寫', () => {
    const trades = Array.from({ length: 8 }, (_, i) => t(`g${i}`));
    expect(buildTagFilterOptions(trades).overflow).toEqual([]);
    expect(buildTagFilterOptions(trades, 3).overflow).toHaveLength(5);
  });
});
