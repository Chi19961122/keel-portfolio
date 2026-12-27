import { FIT_STATE, zoomAround, type ZoomState } from './zoomMath';

export interface Point { x: number; y: number }
export interface Frame { width: number; height: number; ratio: number }
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
export const inChart = ({ x, y }: Point) => ({ x: clamp(x, 0, 1), y: clamp(y, 0, 1) });

/** 縮放和捲動限制以圖片的實際顯示尺寸為準，不把留白算進圖片。 */
export function chartBounds(frame: Frame, view: ZoomState) {
  const width = Math.min(frame.width, frame.height * frame.ratio) * view.scale;
  const height = width / frame.ratio;
  const dx = Math.max(0, (width - frame.width) / 2);
  const dy = Math.max(0, (height - frame.height) / 2);
  const x = clamp(view.x, -dx, dx);
  const y = clamp(view.y, -dy, dy);
  return {
    width, height,
    left: (frame.width - width) / 2 + x,
    top: (frame.height - height) / 2 + y,
    view: { scale: view.scale, x, y },
  };
}

export function chartZoom(frame: Frame, view: ZoomState, scale: number, cursor: Point = { x: 0, y: 0 }) {
  if (scale <= 1) return FIT_STATE;
  return chartBounds(frame, zoomAround(chartBounds(frame, view).view, cursor, scale)).view;
}

/** 平移到指定標記。縮放後方向鍵與筆記索引仍可找回視窗外的價格。 */
export function centerPoint(frame: Frame, view: ZoomState, point: Point) {
  const { width, height } = chartBounds(frame, view);
  return chartBounds(frame, { scale: view.scale, x: (.5 - point.x) * width, y: (.5 - point.y) * height }).view;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const offsets = [
  [0, -31], [0, 31], [31, -24], [-31, -24], [31, 24], [-31, 24], [34, 0], [-34, 0],
  ...[60, 92, 124].flatMap(radius => Array.from({ length: 16 }, (_, i) => {
    const angle = i * Math.PI / 8;
    return [radius * Math.sin(angle), -radius * Math.cos(angle)];
  })),
];

/**
 * 圓點永遠標在原價位。編號優先置於上方，靠邊或重疊時選擇較空的方向。
 * 純顯示位移不傳回筆記，切換裝置可重新排列。
 */
export function chartLabels(pins: Point[], width: number, height: number) {
  const points = pins.map(pin => ({ x: pin.x * width, y: pin.y * height }));
  const labels: Point[] = [];
  const edgeX = Math.min(17, width / 2);
  const edgeY = Math.min(17, height / 2);
  for (const point of points) {
    let best = point;
    let penalty = Infinity;
    for (const [dx, dy] of offsets) {
      const x = clamp(point.x + dx, edgeX, width - edgeX);
      const y = clamp(point.y + dy, edgeY, height - edgeY);
      const candidate = { x, y };
      const cost = labels.reduce((n, p) => n + 10 * Math.max(0, 34 - distance(p, candidate)), 0)
        + points.reduce((n, p) => n + Math.max(0, 21 - distance(p, candidate)), 0);
      if (cost < penalty) { best = candidate; penalty = cost; }
      if (cost === 0) break;
    }
    labels.push(best);
  }
  return labels;
}
