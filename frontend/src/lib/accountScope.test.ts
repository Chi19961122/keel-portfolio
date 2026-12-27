import { describe, expect, it } from 'vitest';
import { parseSelection, resolveAccountIds } from './accountScope';

const platforms = [
  { id: 'x', name: 'Empty', accounts: [] },
  { id: 'a', name: 'Funded', accounts: [
    { id: 'old', name: 'Old', archivedAt: '2026-09-01' },
    { id: 'active', name: 'Now' },
    { id: 'more', name: 'More' },
  ] },
];

describe('帳戶選取偏好', () => {
  it('防禦損毀字串、非字串元素、空白與重複資料', () => {
    for (const raw of [null, '{', 'true', '{}', '["",1]', '[null]']) expect(parseSelection(raw)).toEqual([]);
    expect(parseSelection('["active","active","old"]')).toEqual(['active', 'old']);
  });

  it('僅保留目前仍屬於使用者的帳戶，包括明確選取的封存帳戶', () => {
    expect(resolveAccountIds(platforms, ['more', 'gone', 'old'])).toEqual(['more', 'old']);
  });

  it('首次或全部失效時，跨平台找可用帳戶，最後才選封存帳戶', () => {
    expect(resolveAccountIds(platforms, [])).toEqual(['active']);
    expect(resolveAccountIds(platforms, ['gone'])).toEqual(['active']);
    expect(resolveAccountIds([{ ...platforms[1], accounts: platforms[1].accounts.slice(0, 1) }], [])).toEqual(['old']);
    expect(resolveAccountIds([], ['more'])).toEqual([]);
  });
});
