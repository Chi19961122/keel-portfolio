/** 日輪的幾何座標用 720 單位表示，所有公開日期都從 1 開始。 */
export const SOL_SIZE = 720;
export const SOL_LABEL = 328;
export const SOL_TURN = 2 * Math.PI;

export function polar(radius: number, angle: number): [number, number] {
  return [radius * Math.sin(angle), -radius * Math.cos(angle)];
}

export function solLabel(day: number, count: number) {
  const [x, y] = polar(SOL_LABEL, ((day - 1) * SOL_TURN) / count);
  return { left: `${50 + x * 100 / SOL_SIZE}%`, top: `${50 + y * 100 / SOL_SIZE}%` };
}

/** x、y 是紙面內的相對位置 0..1。十二點是一號，順時針。中心與四個角留給其他操作。 */
export function solDayAt(x: number, y: number, count: number) {
  const dx = x - 0.5;
  const dy = y - 0.5;
  const radius = Math.hypot(dx, dy);
  if (radius < 138 / SOL_SIZE || radius > 0.5 || count < 1) return null;
  const position = Math.atan2(dx, -dy) * count / SOL_TURN;
  return ((Math.round(position) + count) % count) + 1;
}

/** 長度只表達當月相對強弱，精確值一律從帳本取得。隱藏後連交易日與否都不外露。 */
export function solFolds(values: readonly (number | null)[], hidden: boolean) {
  const max = Math.max(...values.map((value) => Math.abs(value ?? 0)), 1);
  return values.map((value) => ({
    traded: !hidden && value !== null,
    sign: hidden ? 0 : Math.sign(value ?? 0),
    height: hidden ? 244 : value === null ? 186
      : 232 + Math.sign(value) * 39 * Math.sqrt(Math.abs(value) / max),
  }));
}
