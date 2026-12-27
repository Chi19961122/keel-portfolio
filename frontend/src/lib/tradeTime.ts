/** PostgreSQL 的交易時刻可到微秒。Date.parse 只保留毫秒，剩下三位需另外比較。 */
export function tradeInstant(value: string) {
  const fraction = value.match(/\.(\d+)/)?.[1] ?? '';
  return { time: Date.parse(value), micros: Number(fraction.padEnd(6, '0').slice(3, 6)) };
}

/** 帶時區的兩個時刻相減，含不足一毫秒的差異。 */
export function tradeElapsedMs(openedAt: string, closedAt: string): number {
  const start = tradeInstant(openedAt);
  const end = tradeInstant(closedAt);
  return end.time - start.time + (end.micros - start.micros) / 1000;
}
