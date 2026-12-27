import type { Trade } from '@/types/trade';

/** 只有扣費後（舊單採帳載）損益大於零才是勝單。持平計入總筆數，單獨呈現。 */
export function isWin(trade: Pick<Trade, 'pnl'>) {
  return trade.pnl > 0;
}

export function pnlTone(value: number) {
  return value > 0 ? 'green' : value < 0 ? 'red' : 'ink';
}

export function pnlColor(value: number, chart = false) {
  const tone = pnlTone(value);
  return chart && value !== 0 ? `var(--chart-${tone})` : `var(--${tone})`;
}

/** 已入帳金額最多兩位小數，先換成整數分再相加，避免抵銷後出現極小的正負數。 */
export function addPnl(left: number, right: number) {
  return (Math.round(left * 100) + Math.round(right * 100)) / 100;
}

export function summarizeOutcomes(trades: Pick<Trade, 'pnl'>[]) {
  let winsCount = 0;
  let lossesCount = 0;
  let grossWin = 0;
  let grossLoss = 0;
  for (const trade of trades) {
    if (isWin(trade)) {
      winsCount++;
      grossWin = addPnl(grossWin, trade.pnl);
    } else if (trade.pnl < 0) {
      lossesCount++;
      grossLoss = addPnl(grossLoss, -trade.pnl);
    }
  }
  const tradesCount = trades.length;
  const netPnl = addPnl(grossWin, -grossLoss);
  const avgWin = winsCount ? grossWin / winsCount : null;
  const avgLoss = lossesCount ? grossLoss / lossesCount : null;
  return {
    tradesCount,
    winsCount,
    lossesCount,
    breakEvenCount: tradesCount - winsCount - lossesCount,
    winRate: tradesCount ? (winsCount / tradesCount) * 100 : 0,
    netPnl,
    grossWin,
    grossLoss,
    profitFactor: grossLoss ? grossWin / grossLoss : null,
    avgWin,
    avgLoss,
    avgWL: avgWin != null && avgLoss ? avgWin / avgLoss : null,
    expectancy: tradesCount ? netPnl / tradesCount : 0,
  };
}

/** R 的分母與 PostgreSQL avg(abs(pnl))::numeric(18,2) 一致。用分累加後只捨入平均數一次。 */
export function historicalLoss(trades: readonly Pick<Trade, 'pnl'>[]) {
  let cents = 0;
  let losingTradeCount = 0;
  for (const { pnl } of trades) {
    if (pnl >= 0) continue;
    cents += Math.round(-pnl * 100);
    losingTradeCount += 1;
  }
  const averageLoss = losingTradeCount ? Math.round(cents / losingTradeCount) / 100 : null;
  return { averageLoss, losingTradeCount };
}
