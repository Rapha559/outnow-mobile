export type FeePair = {
  country: string | null;
  bookingBps: number;
  commissionBps: number;
  locked: boolean;
};

export function validBps(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 10000;
}

export function estimateTicket(price: string | number, rates: FeePair) {
  const raw = String(price).trim();
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(raw) || !validBps(rates.bookingBps) || !validBps(rates.commissionBps)) return null;
  const minor = Math.round(Number(raw) * 100);
  const commission = Math.round(minor * rates.commissionBps / 10000);
  const booking = Math.round(minor * rates.bookingBps / 10000);
  return { booking, commission, customer: minor + booking, proceeds: minor - commission };
}

// Round once for the full basket, respecting a zero rate and free issue.
export function doorTotalPence(subtotalPence: number, bookingBps: unknown, method: 'FREE' | 'COMPLIMENTARY' | 'STRIPE_TERMINAL') {
  if (method === 'COMPLIMENTARY' || method === 'FREE') return 0;
  if (!Number.isSafeInteger(subtotalPence) || subtotalPence < 0 || !validBps(bookingBps)) return null;
  return subtotalPence + Math.round(subtotalPence * bookingBps / 10000);
}

// Existing fee responses without a booking rate use the original buyer terms.
export function buyerBookingMinor(subtotal: number, bookingBps = 500) {
  if (!validBps(bookingBps) || !Number.isSafeInteger(subtotal) || subtotal < 0) throw new Error('Invalid quote');
  const remainder = subtotal % 10000;
  return ((subtotal - remainder) / 10000) * bookingBps + Math.round(remainder * bookingBps / 10000);
}
