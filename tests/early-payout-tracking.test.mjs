import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { earlyPayoutTracking, currentApplicationTerms, applicationTermsAccepted, agreementConsentKey } from '../src/lib/early-payout-tracking.ts';

const base = { status: 'ELIGIBLE_NOT_FUNDED', fundedAmount: 0, transferStatus: 'NOT_INITIATED',
  promoterStatus: { code: 'APPROVED_NOT_FUNDED', title: 'Eligibility approved', message: 'No live payment sent', realMoneyTransferred: false } };
const batch = (status, recorded = false) => ({ status, sourceCount: 2, reconciledSources: recorded ? 1 : 0, hasRecordedStripeTransfer: recorded });
test('approval is not a transfer; sandbox records are always labelled test', () => {
  assert.equal(earlyPayoutTracking(base).mode, 'unverified');
  const result = earlyPayoutTracking({ ...base, fundedAmount: 20, transferStatus: 'TEST_CONNECT_TRANSFER_CREATED',
    fundingBatch: batch('TRANSFERRED', true), promoterStatus: { ...base.promoterStatus, code: 'TEST_COMPLETED' } });
  assert.equal(result.mode, 'test');
  assert.equal(result.historicalTransfer, false);
  assert.match(result.note, /No real money/);
  assert.match(result.recordedLabel, /test/);
});
test('live reservation, processing, cancellation, partial and full transfers are distinct from bank arrival', () => {
  for (const state of ['LIVE_PLANNED', 'LIVE_PROCESSING', 'LIVE_CANCELLED']) {
    const result = earlyPayoutTracking({ ...base, fundingBatch: batch(state) });
    assert.equal(result.mode, 'live');
    assert.equal(result.historicalTransfer, false);
    assert.match(result.note, /not a transfer/);
  }
  for (const state of ['LIVE_PROCESSING', 'LIVE_TRANSFERRED', 'LIVE_PARTIALLY_CANCELLED']) {
    const result = earlyPayoutTracking({ ...base, fundedAmount: 20, transferStatus: 'LIVE_CONNECT_PARTIALLY_FUNDED',
      fundingBatch: batch(state, true), promoterStatus: { ...base.promoterStatus, code: 'LIVE_PARTIALLY_FUNDED', realMoneyTransferred: true } });
    assert.equal(result.mode, 'live');
    assert.equal(result.historicalTransfer, true);
    assert.match(result.note, /Bank arrival is not verified/);
  }
});
test('reversal and mixed or unverifiable data cannot imply settled funds', () => {
  const reversed = earlyPayoutTracking({ ...base, isFrozen: true, fundedAmount: 20, transferStatus: 'LIVE_TRANSFER_REVERSED_REVIEW',
    fundingBatch: batch('LIVE_TRANSFERRED', true), promoterStatus: { ...base.promoterStatus, code: 'TRANSFER_REVIEW', realMoneyTransferred: true } });
  assert.equal(reversed.review, true);
  assert.match(reversed.note, /historical/);
  for (const app of [
    { ...base, fundingBatch: batch('LIVE_TRANSFERRED', true), transferStatus: 'TEST_CONNECT_TRANSFER_CREATED' },
    { ...base, transferStatus: 'LIVE_CONNECT_TRANSFER_CREATED' },
    { ...base, fundedAmount: 20, promoterStatus: { ...base.promoterStatus, realMoneyTransferred: true } },
  ]) {
    const result = earlyPayoutTracking(app);
    assert.equal(result.mode, 'unverified');
    assert.equal(result.historicalTransfer, false);
    assert.equal(result.review, true);
  }
});
test('application terms must come from the server and be accepted by exact version', () => {
  const old = currentApplicationTerms({ termsVersion: 'v2', terms: [{ heading: 'Terms', body: 'Original text' }] });
  const updated = currentApplicationTerms({ termsVersion: 'v3', terms: [{ heading: 'Terms', body: 'Corrected text' }] });
  assert.ok(old && updated);
  assert.equal(applicationTermsAccepted(old, 'v2'), true);
  assert.equal(applicationTermsAccepted(updated, 'v2'), false);
  assert.equal(applicationTermsAccepted(updated, 'v3'), true);
  for (const invalid of [{}, { termsVersion: 'v3', terms: [] }, { termsVersion: 'v3', terms: [{ heading: 'Text' }] }]) {
    assert.equal(currentApplicationTerms(invalid), null);
  }
});
test('agreement consent is bound to application, version, amount and hash', () => {
  const agreement = { signed: false, version: 'agreement-v1', amount: 20, documentHash: 'a'.repeat(64) };
  const key = agreementConsentKey('app1', agreement);
  assert.ok(key);
  assert.notEqual(key, agreementConsentKey('app2', agreement));
  assert.notEqual(key, agreementConsentKey('app1', { ...agreement, version: 'agreement-v2' }));
  assert.notEqual(key, agreementConsentKey('app1', { ...agreement, amount: 30 }));
  assert.notEqual(key, agreementConsentKey('app1', { ...agreement, documentHash: 'b'.repeat(64) }));
  assert.equal(agreementConsentKey('app1', { ...agreement, documentHash: undefined }), null);
  assert.equal(agreementConsentKey('app1', { ...agreement, signed: true }), null);
});
test('mobile screen does not contain live transfer or admin controls; new signing sends the document hash', () => {
  const source = readFileSync(new URL('../src/app/promoter/early-payout.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\/api\/admin\/|SEND LIVE GBP STRIPE TRANSFER|live disbursements remain disabled|Transfers are currently disabled/);
  assert.match(source, /agreementBindingVersion: 1, expectedDocumentHash: app\.fundingAgreement\.documentHash/);
  assert.match(source, /termsVersion: terms\.version/);
});
