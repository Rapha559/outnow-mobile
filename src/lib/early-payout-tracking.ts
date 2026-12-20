export type FundingMode = 'live' | 'test' | 'unverified';

type TrackingApplication = {
  status: string;
  transferStatus?: string;
  isFrozen?: boolean;
  fundedAmount?: number;
  promoterStatus?: { code: string; title: string; message: string; realMoneyTransferred: boolean };
  fundingBatch?: { status: string; sourceCount: number; reconciledSources: number; hasRecordedStripeTransfer: boolean } | null;
};

const LIVE_BATCHES = ['LIVE_PLANNED', 'LIVE_PROCESSING', 'LIVE_TRANSFERRED', 'LIVE_CANCELLED', 'LIVE_PARTIALLY_CANCELLED'];
const TEST_BATCHES = ['PLANNED', 'PROCESSING', 'TRANSFERRED', 'CANCELLED'];

/** The API is authoritative. A recorded transfer never proves bank arrival. */
export function earlyPayoutTracking(app: TrackingApplication) {
  const batch = app.fundingBatch;
  const transfer = app.transferStatus ?? '';
  const code = app.promoterStatus?.code ?? '';
  const live = LIVE_BATCHES.includes(batch?.status ?? '');
  const test = TEST_BATCHES.includes(batch?.status ?? '') || transfer.startsWith('TEST_') || code.startsWith('TEST_');
  const conflict = (live && test) || (!live && transfer.startsWith('LIVE_')) ||
    (!live && code.startsWith('LIVE_')) || (!live && app.promoterStatus?.realMoneyTransferred === true);
  const mode: FundingMode = conflict ? 'unverified' : live ? 'live' : test ? 'test' : 'unverified';
  const review = conflict || !!app.isFrozen || transfer.includes('REVERSED') || code === 'TRANSFER_REVIEW' || transfer === 'FAILED';
  const historicalTransfer = mode === 'live' && app.promoterStatus?.realMoneyTransferred === true &&
    batch?.hasRecordedStripeTransfer === true && (app.fundedAmount ?? 0) > 0;
  const title = conflict ? 'Funding record needs verification' : app.promoterStatus?.title ?? 'Application status';
  const message = conflict ? 'OutNow must verify this funding record before it can be treated as a live advance.' :
    app.promoterStatus?.message ?? 'Refresh to obtain the latest verified status from OutNow.';
  const note = mode === 'test' ? 'Isolated Stripe test data. No real money or bank deposit is implied.' :
    mode === 'live' ? (review ? 'This advance is under review. Recorded amounts may be historical and bank arrival is not verified.' :
      historicalTransfer ? 'A transfer to your Stripe connected account is recorded. Bank arrival is not verified here.' :
        'A funding reservation is not a transfer or a bank deposit.') :
      'These are application or ledger records, not proof of a live transfer or bank deposit.';
  return {
    mode, review, historicalTransfer, title, message, note,
    recordedLabel: mode === 'test' ? 'Recorded test advance' : mode === 'live' ? 'Recorded live advance' : 'Funding recorded (unverified)',
    recoveryLabel: mode === 'test' ? 'Test recovery offsets' : 'Recovery offsets recorded',
    outstandingLabel: mode === 'test' ? 'Test balance after offsets' : 'Unrecovered advance in ledger',
    batchLabel: mode === 'live' ? 'Live GBP funding' : mode === 'test' ? 'Stripe test funding' : 'Funding record',
  };
}

export type ApplicationTerms = { version: string; sections: { heading: string; body: string }[] };
export function currentApplicationTerms(response: { termsVersion?: unknown; terms?: unknown }): ApplicationTerms | null {
  if (typeof response.termsVersion !== 'string' || !response.termsVersion.trim() ||
      !Array.isArray(response.terms) || response.terms.length === 0 ||
      !response.terms.every(section => section && typeof section.heading === 'string' &&
        section.heading.trim() && typeof section.body === 'string' && section.body.trim())) return null;
  return { version: response.termsVersion, sections: response.terms };
}
export function applicationTermsAccepted(terms: ApplicationTerms | null, acceptedVersion: string | null) {
  return !!terms && terms.version === acceptedVersion;
}

export type AgreementDocument = { signed: boolean; version: string; amount: number; documentHash?: string };
export function agreementConsentKey(applicationId: string, agreement?: AgreementDocument | null): string | null {
  if (!agreement || agreement.signed || typeof agreement.documentHash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(agreement.documentHash) || !Number.isFinite(agreement.amount) || agreement.amount <= 0) return null;
  return JSON.stringify([applicationId, agreement.version, agreement.amount, agreement.documentHash]);
}
