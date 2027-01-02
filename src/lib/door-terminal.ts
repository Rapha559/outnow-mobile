import type { PaymentIntentResultType, useStripeTerminal } from '@stripe/stripe-terminal-react-native';

type Reader = Pick<ReturnType<typeof useStripeTerminal>,
  'retrievePaymentIntent' | 'collectPaymentMethod' | 'confirmPaymentIntent'>;

export type SaleResult = {
  success: true;
  state: 'COMPLETED' | 'REQUIRES_TERMINAL';
  orderId: string;
  clientSecret?: string;
  paymentIntentId?: string;
  currency?: string;
  totalPence?: number;
  emailSent?: boolean;
};

export type CompleteResult = { success: true; state: 'COMPLETED'; orderId: string; emailSent?: boolean };

const review = 'Check the order in Box Office before starting another sale.';

// Only the server's reconciliation can complete a sale. Never retry an uncertain tap here.
export async function finishDoorSale(
  sale: SaleResult,
  method: 'STRIPE_TERMINAL' | 'FREE' | 'COMPLIMENTARY',
  expectedPence: number,
  reader: Reader,
  complete: (orderId: string) => Promise<CompleteResult>,
  expectedLive: boolean,
  checkReader: () => Promise<void>,
  ensureActive: () => void,
): Promise<boolean> {
  if (sale?.success !== true || typeof sale.orderId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(sale.orderId)) {
    throw new Error(`Unable to verify this sale. ${review}`);
  }
  const { orderId, paymentIntentId, clientSecret } = sale;
  if (method !== 'STRIPE_TERMINAL') {
    if ((method !== 'FREE' && method !== 'COMPLIMENTARY') || sale.state !== 'COMPLETED' || expectedPence !== 0 ||
        (sale.totalPence !== undefined && sale.totalPence !== 0)) throw new Error(`Unexpected sale response. ${review}`);
    return sale.emailSent === true;
  }

  if (!Number.isSafeInteger(expectedPence) || expectedPence < 30 || expectedPence > 99_999_999 ||
      sale.totalPence !== expectedPence) {
    throw new Error(`The total changed. Card collection stopped. ${review}`);
  }
  // A status check may already be paid. Do not collect again.
  if (sale.state === 'COMPLETED' && (sale.currency === undefined || sale.currency === 'gbp')) return sale.emailSent === true;
  if (sale.state !== 'REQUIRES_TERMINAL' || sale.currency !== 'gbp' ||
      typeof paymentIntentId !== 'string' || !/^pi_[A-Za-z0-9]+$/.test(paymentIntentId) ||
      typeof clientSecret !== 'string' || !clientSecret.startsWith(`${paymentIntentId}_secret_`) ||
      !/^pi_[A-Za-z0-9]+_secret_[A-Za-z0-9_-]+$/.test(clientSecret)) {
    throw new Error(`Unable to verify the GBP payment. ${review}`);
  }

  function checked(result: PaymentIntentResultType, status: 'requiresPaymentMethod' | 'requiresConfirmation' | 'succeeded') {
    const intent = result?.paymentIntent;
    if (result?.error || !intent || intent.id !== paymentIntentId || intent.amount !== expectedPence ||
        intent.currency?.toLowerCase() !== 'gbp' || intent.livemode !== expectedLive || intent.status !== status) {
      throw new Error('Unverified payment');
    }
    return intent;
  }

  try {
    const retrieved = checked(await reader.retrievePaymentIntent(clientSecret), 'requiresPaymentMethod');
    await checkReader();
    const collected = checked(await reader.collectPaymentMethod({
      paymentIntent: retrieved, skipTipping: true, skipDonation: true,
    }), 'requiresConfirmation');
    ensureActive();
    // processPaymentIntent combines collection and confirmation. Confirm the inspected tap only.
    checked(await reader.confirmPaymentIntent({ paymentIntent: collected }), 'succeeded');
    const receipt = await complete(orderId);
    if (receipt?.success !== true || receipt.state !== 'COMPLETED' || receipt.orderId !== orderId) {
      throw new Error('Unverified receipt');
    }
    return receipt.emailSent === true;
  } catch {
    // A network failure after confirmation does not mean the card was declined.
    throw new Error(`Payment unverified for order ${orderId}. ${review}`);
  }
}
