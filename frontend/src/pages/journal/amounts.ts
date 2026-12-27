import { PORTFOLIO } from '@/lib/apiConfig';
import { etfSummary, twd, type Lot } from '@/lib/etf';
import { fmtMoneyExact } from '@/lib/format';

export function journalMoney(n: number) {
  return PORTFOLIO ? twd(n, 2) : fmtMoneyExact(n);
}

export function simpleReturn(lots: readonly Lot[]) {
  const { returnPct } = etfSummary(lots);
  return returnPct == null ? '—' : returnPct.toFixed(2) + '%';
}
