/** Receipt values come from the server, never from the display-currency preference. */
const locales: Record<string, string> = { GBP: 'en-GB', NGN: 'en-NG', EUR: 'en-IE', USD: 'en-US', CAD: 'en-CA' };

export function recordedMoney(value: number | null | undefined, currency: string | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || !currency || !Object.hasOwn(locales, currency)) return 'Unavailable';
  return new Intl.NumberFormat(locales[currency], { style: 'currency', currency, currencyDisplay: 'code' }).format(value);
}

export function refundPayload(value: number, limit: number | null, currency: string | null | undefined) {
  if (!currency || !Object.hasOwn(locales, currency) || typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) throw new Error('Refund amount is unavailable. Refresh the order.');
  if (currency !== 'GBP') return { refundAll: true };
  if (!Number.isFinite(value) || value <= 0 || value > limit || Math.abs(value * 100 - Math.round(value * 100)) > 0.000001) throw new Error('Enter a valid refund amount within the available balance.');
  return { amount: value };
}

export function purchaseTotals(orders: Array<{status: string; paidCurrency: string; paidTotal: number | null}>) {
  const totals: Record<string, number> = {};
  for (const order of orders) {
    if (!['PAID','PARTIALLY_REFUNDED','REFUNDED'].includes(order.status)) continue;
    if (!Object.hasOwn(locales, order.paidCurrency) || typeof order.paidTotal !== 'number' || !Number.isFinite(order.paidTotal)) continue;
    totals[order.paidCurrency] = (totals[order.paidCurrency] || 0) + Math.round(order.paidTotal * 100);
  }
  return Object.entries(totals).map(([currency, minor]) => ({ currency, amount: minor / 100 }));
}

export function passIsUsable(ticket: { status: string; checkedInAt?: string | null; event: { status: string }; order: { status: string } }): boolean {
  return ['VALID','ACTIVE'].includes(ticket.status) && !ticket.checkedInAt && ticket.event.status !== 'CANCELLED' && ['PAID','PARTIALLY_REFUNDED'].includes(ticket.order.status);
}
