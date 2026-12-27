// Keep the fee and price in integer cents so exact-budget purchases never lose a share.
const feeCents = 100;

function positiveCents(raw: string) {
  const value = raw.trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(value)) return null;
  const [units, fraction = ''] = value.replaceAll(',', '').split('.');
  const cents = Number(units) * 100 + Number(fraction.padEnd(2, '0'));
  return cents > 0 && Number.isSafeInteger(cents) && cents <= 999_999_999_999 ? cents : null;
}

export function calculateInvestment(budget: string, price: string) {
  const available = positiveCents(budget);
  const perShare = positiveCents(price);
  if (available == null || perShare == null) {
    return { invalidBudget: available == null, invalidPrice: perShare == null, estimate: null };
  }
  const shares = Math.floor(Math.max(0, available - feeCents) / perShare);
  const fee = shares ? feeCents : 0;
  const cost = shares * perShare + fee;
  return {
    invalidBudget: false, invalidPrice: false,
    estimate: { shares, fee: fee / 100, cost: cost / 100, remaining: (available - cost) / 100 },
  };
}
