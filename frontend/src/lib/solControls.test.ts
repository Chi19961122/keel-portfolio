import { describe, expect, it } from 'vitest';
import { foldShare, nextPaperKey } from './solControls';

describe('正式站與可攜介面共用的日輪控制', () => {
  it('正負值共用線性尺度，缺值和無效尺度不畫虛假的長度', () => {
    expect(foldShare(-40, 200)).toBe(0.2);
    expect(foldShare(40, 200)).toBe(0.2);
    expect(foldShare(301, 200)).toBe(1);
    expect(foldShare(0, 200)).toBe(0);
    expect(foldShare(NaN, 200)).toBe(0);
    expect(foldShare(200, -1)).toBe(0);
    expect(foldShare(200, 0)).toBe(0);
    expect(foldShare(Infinity, 2)).toBe(0);
  });
  it('七鍵循環，移動焦點不會誤觸選頁', () => {
    expect(nextPaperKey('ArrowLeft', 0, 7)).toBe(6);
    expect(nextPaperKey('ArrowRight', 6, 7)).toBe(0);
    expect(nextPaperKey('Home', 3, 7)).toBe(0);
    expect(nextPaperKey('End', 3, 7)).toBe(6);
    for (const key of ['Enter', ' ', 'Tab', 'ArrowDown', 'Escape']) {
      expect(nextPaperKey(key, 0, 7)).toBeUndefined();
    }
    expect(nextPaperKey('Home', -1, 7)).toBeUndefined();
  });
});
