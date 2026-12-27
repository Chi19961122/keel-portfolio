import { describe, expect, it } from 'vitest';
import { SOL_SIZE, SOL_TURN, polar, solDayAt, solFolds, solLabel } from './solDial';

describe('日輪的選日和紙面', () => {
  it.each([28, 29, 30, 31])('%i 天的標記、摺紙與點擊同角，跨月接縫不偏移', (count) => {
    for (let n = 1; n <= count; n++) {
      const { left, top } = solLabel(n, count);
      expect(solDayAt(parseFloat(left) / 100, parseFloat(top) / 100, count)).toBe(n);
      for (const offset of [-0.499, 0, 0.499]) {
        const [x, y] = polar(167, ((n - 1 + offset) * SOL_TURN) / count);
        expect(solDayAt(0.5 + x / SOL_SIZE, 0.5 + y / SOL_SIZE, count)).toBe(n);
      }
    }
    expect(solDayAt(0.5, 0, count)).toBe(1);
    expect(solDayAt(0.5, 0.5, count)).toBeNull();
    expect(solDayAt(0, 0, count)).toBeNull();
    expect(solDayAt(1.1, 0.5, count)).toBeNull();
  });

  it('留白、虧損、打平與獲利分層，不讓極端值抹去方向', () => {
    const folds = solFolds([null, -400, -100, 0, 0.01, 400], false);
    expect(folds.map((f) => f.sign)).toEqual([0, -1, -1, 0, 1, 1]);
    expect(folds.map((f) => f.traded)).toEqual([false, true, true, true, true, true]);
    expect(folds.map((f) => f.height)).toEqual([186, 193, 212.5, 232, 232.195, 271]);
    expect(solFolds([null, 0], false).map((f) => f.height)).toEqual([186, 232]);
  });

  it('隱私模式下每片紙都相同，連交易活動也不透過刻度透露', () => {
    expect(solFolds([200, null, 0, -19], true)).toEqual(
      Array(4).fill({ height: 244, traded: false, sign: 0 }),
    );
  });
});
