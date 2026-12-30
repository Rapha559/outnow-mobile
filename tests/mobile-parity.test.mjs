import test from 'node:test';
import { buyerBookingMinor, doorTotalPence, estimateTicket } from '../src/lib/event-fees.ts';
import assert from 'node:assert/strict';
import { recordedMoney, refundPayload, purchaseTotals, passIsUsable } from '../src/lib/recorded-money.ts';

test('receipt uses recorded currency, not user preference',()=>{
  for(const code of ['GBP','NGN','EUR','USD','CAD'])assert.match(recordedMoney(20,code),new RegExp(code));
  assert.equal(recordedMoney(null,'GBP'),'Unavailable');
  assert.equal(recordedMoney(20,undefined),'Unavailable');
  assert.equal(recordedMoney(20,'XYZ'),'Unavailable');
  assert.match(recordedMoney(0,'GBP'),/0\.00/);
});
test('GBP can request validated partial refunds; other currencies request remaining balance',()=>{
  assert.deepEqual(refundPayload(1.25,12.5,'GBP'),{amount:1.25});
  for(const code of ['NGN','EUR','USD','CAD'])assert.deepEqual(refundPayload(NaN,100,code),{refundAll:true});
  for(const value of [-1,0,100,1.234,NaN])assert.throws(()=>refundPayload(value,10,'GBP'));
  assert.throws(()=>refundPayload(1,null,'GBP'));
  assert.throws(()=>refundPayload(1,10,null));
});
test('purchase totals never combine currencies or count unpaid orders',()=>{
  assert.deepEqual(purchaseTotals([
    {status:'PAID',paidCurrency:'GBP',paidTotal:1.1},
    {status:'PAID',paidCurrency:'GBP',paidTotal:2.2},
    {status:'PARTIALLY_REFUNDED',paidCurrency:'USD',paidTotal:150},
    {status:'PENDING',paidCurrency:'GBP',paidTotal:99},
    {status:'PAID',paidCurrency:'NGN',paidTotal:null},
  ]),[{currency:'GBP',amount:3.3},{currency:'USD',amount:150}]);
});
test('only unused, paid and non-cancelled passes can expose entry QR',()=>{
  const ticket={status:'VALID',checkedInAt:null,event:{status:'APPROVED'},order:{status:'PAID'}};
  assert.equal(passIsUsable(ticket),true);
  for(const status of ['USED','REFUNDED','VOID','TRANSFERRED','CANCELLED'])assert.equal(passIsUsable({...ticket,status}),false);
  assert.equal(passIsUsable({...ticket,checkedInAt:'2026-12-18'}),false);
  assert.equal(passIsUsable({...ticket,event:{status:'CANCELLED'}}),false);
  assert.equal(passIsUsable({...ticket,order:{status:'REFUNDED'}}),false);
});

test('per-event promoter and buyer amounts are rounded independently', () => {
  const rates = { country: 'GB', commissionBps: 250, bookingBps: 425, locked: false };
  assert.deepEqual(estimateTicket('20.20', rates), { booking: 86, commission: 51, proceeds: 1969, customer: 2106 });
  assert.deepEqual(estimateTicket(0, rates), { booking: 0, commission: 0, proceeds: 0, customer: 0 });
  assert.equal(estimateTicket('', rates), null);
  assert.equal(estimateTicket('1.999', rates), null);
  assert.equal(estimateTicket('1', { ...rates, bookingBps: NaN }), null);
});
test('terminal price uses locked basis points once on the basket, with no fallback rate', () => {
  assert.equal(doorTotalPence(2020, 500, 'STRIPE_TERMINAL'), 2121);
  assert.equal(doorTotalPence(2020, 425, 'STRIPE_TERMINAL'), 2106);
  assert.equal(doorTotalPence(2020, 0, 'STRIPE_TERMINAL'), 2020);
  for (const rate of [undefined, null, -1, 1.5, '500', 10001]) {
    assert.equal(doorTotalPence(2020, rate, 'STRIPE_TERMINAL'), null);
  }
  assert.equal(doorTotalPence(0, undefined, 'FREE'), 0);
  assert.equal(doorTotalPence(2020, 425, 'COMPLIMENTARY'), 0);
});

test('event price uses the locked booking rate before a promotional quote', () => {
  assert.equal(buyerBookingMinor(2020, 425), 86);
  assert.equal(buyerBookingMinor(2020, 0), 0);
  assert.equal(buyerBookingMinor(2020), 101);
  assert.equal(buyerBookingMinor(0, 720), 0);
});
