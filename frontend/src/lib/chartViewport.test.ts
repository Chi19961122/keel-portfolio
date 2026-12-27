import { expect, it } from 'vitest';
import { centerPoint, chartBounds, chartLabels, chartZoom } from './chartViewport';
import { FIT_STATE } from './zoomMath';

const frame = { width: 400, height: 300, ratio: 2 };
it('以游標為中心放大，拖到邊緣不露出空白，縮回原始位置', () => {
  expect(chartBounds(frame, FIT_STATE)).toMatchObject({ width: 400, height: 200, left: 0, top: 50 });
  const zoom = chartZoom(frame, FIT_STATE, 3, { x: 105, y: -25 });
  const bounds = chartBounds(frame, zoom);
  expect(bounds.left + bounds.width * (305 / 400)).toBeCloseTo(305);
  expect(bounds.top + bounds.height * (75 / 200)).toBeCloseTo(125);
  const edge = chartBounds(frame, { ...zoom, x: 9000, y: -9000 });
  expect(edge.left).toBe(0);
  expect(edge.top + edge.height).toBe(frame.height);
  expect(chartZoom(frame, zoom, .9)).toEqual(FIT_STATE);
});

it('標記在長圖、橫圖不同象限都能定位', () => {
  for (const ratio of [.25, 1, 2.4, 5]) {
    const viewport = { ...frame, ratio };
    for (const x of [0, .1, .75, 1]) for (const y of [0, .5, .9, 1]) {
      const { width, height, left, top } = chartBounds(viewport, centerPoint(viewport, { scale: 4, x: 0, y: 0 }, { x, y }));
      expect(left + x * width).toBeGreaterThanOrEqual(-.0001);
      expect(left + x * width).toBeLessThanOrEqual(frame.width + .0001);
      expect(top + y * height).toBeGreaterThanOrEqual(-.0001);
      expect(top + y * height).toBeLessThanOrEqual(frame.height + .0001);
    }
  }
});

it('四角和密集的標記編號完整可讀，不修改原始相對座標', () => {
  const pins = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 },
    ...Array.from({ length: 6 }, () => ({ x: .5, y: .5 }))];
  const values = chartLabels(pins, 288, 142);
  expect(pins[0]).toEqual({ x: 0, y: 0 });
  for (const [index, label] of values.entries()) {
    expect(label.x).toBeGreaterThanOrEqual(17);
    expect(label.y).toBeGreaterThanOrEqual(17);
    expect(label.x).toBeLessThanOrEqual(271);
    expect(label.y).toBeLessThanOrEqual(125);
    for (const other of values.slice(index + 1)) {
      expect(Math.hypot(label.x - other.x, label.y - other.y)).toBeGreaterThanOrEqual(32);
    }
  }
});
