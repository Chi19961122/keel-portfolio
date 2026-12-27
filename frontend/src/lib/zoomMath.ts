/**
 * 圖片檢視（ImageLightbox）的縮放數學。純函式，無 React 相依。
 *
 * 座標約定：`scale` 以「符合視窗」為 1；`x`、`y` 是圖片中心相對於視窗中心的位移（px），
 * 畫面上的樣式是 `translate(x, y) scale(scale)`，transform-origin 為圖片中心。
 */
export interface ZoomState {
  scale: number;
  x: number;
  y: number;
}

export const MIN_SCALE = 0.25;
export const MAX_SCALE = 8;
/** 按一次 ＋／－ 的倍率。 */
export const ZOOM_STEP = 1.25;

export const FIT_STATE: ZoomState = { scale: 1, x: 0, y: 0 };

export function clampScale(scale: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

/**
 * 以 `cursor`（相對於視窗中心的座標）為不動點縮放到 `nextScale`。
 *
 * 螢幕上圖片某點 q（相對圖片中心）的位置是 offset + scale·q；要讓游標下的點不動：
 * q = (cursor − offset)/scale，新位移 = cursor − nextScale·q。
 * 縮到 ≤ 1（比符合視窗還小或剛好）時圖片本來就整張在畫面內，位移歸零，避免圖片被推到角落。
 */
export function zoomAround(state: ZoomState, cursor: { x: number; y: number }, nextScale: number): ZoomState {
  const scale = clampScale(nextScale);
  if (scale <= 1) return { scale, x: 0, y: 0 };
  const ratio = scale / state.scale;
  return {
    scale,
    x: cursor.x - (cursor.x - state.x) * ratio,
    y: cursor.y - (cursor.y - state.y) * ratio,
  };
}

/** 滾輪一格的縮放倍率：deltaY 向上（負）放大、向下（正）縮小；用指數讓連續滾動手感一致。 */
export function wheelFactor(deltaY: number): number {
  return Math.exp(-deltaY * 0.0015);
}
