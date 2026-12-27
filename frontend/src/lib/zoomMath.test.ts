import { describe, expect, it } from 'vitest';
import { FIT_STATE, MAX_SCALE, MIN_SCALE, clampScale, wheelFactor, zoomAround } from './zoomMath';

describe('clampScale', () => {
  it('限制在 MIN～MAX 之間', () => {
    expect(clampScale(100)).toBe(MAX_SCALE);
    expect(clampScale(0.001)).toBe(MIN_SCALE);
    expect(clampScale(2)).toBe(2);
  });
});

describe('zoomAround', () => {
  it('以視窗中心縮放：位移維持 0', () => {
    const next = zoomAround(FIT_STATE, { x: 0, y: 0 }, 2);
    expect(next).toEqual({ scale: 2, x: 0, y: 0 });
  });

  it('以游標為不動點：游標下的圖片點縮放前後在螢幕上的位置相同', () => {
    const state = { scale: 2, x: 30, y: -20 };
    const cursor = { x: 100, y: 50 };
    const next = zoomAround(state, cursor, 4);
    // 游標下的圖片點 q（相對圖片中心）：縮放前後螢幕位置都應等於 cursor。
    const qx = (cursor.x - state.x) / state.scale;
    const qy = (cursor.y - state.y) / state.scale;
    expect(next.x + next.scale * qx).toBeCloseTo(cursor.x, 6);
    expect(next.y + next.scale * qy).toBeCloseTo(cursor.y, 6);
  });

  it('縮到符合視窗或更小時位移歸零', () => {
    const next = zoomAround({ scale: 3, x: 200, y: 100 }, { x: 10, y: 10 }, 1);
    expect(next).toEqual({ scale: 1, x: 0, y: 0 });
    expect(zoomAround({ scale: 3, x: 200, y: 100 }, { x: 10, y: 10 }, 0.5)).toEqual({ scale: 0.5, x: 0, y: 0 });
  });

  it('超出範圍會被夾住', () => {
    expect(zoomAround(FIT_STATE, { x: 0, y: 0 }, 999).scale).toBe(MAX_SCALE);
    expect(zoomAround(FIT_STATE, { x: 0, y: 0 }, 0.0001).scale).toBe(MIN_SCALE);
  });
});

describe('wheelFactor', () => {
  it('向上滾放大、向下滾縮小、不動為 1', () => {
    expect(wheelFactor(-100)).toBeGreaterThan(1);
    expect(wheelFactor(100)).toBeLessThan(1);
    expect(wheelFactor(0)).toBe(1);
  });
});
