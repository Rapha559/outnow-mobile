import test from 'node:test';
import { finishDoorSale } from '../src/lib/door-terminal.ts';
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

const cardSale = {
  success: true, state: 'REQUIRES_TERMINAL', orderId: 'order_1', totalPence: 2100,
  currency: 'gbp', paymentIntentId: 'pi_fixture', clientSecret: 'pi_fixture_secret_example',
};
const steps = ['retrieve', 'collect', 'confirm', 'complete'];

function booth({sale = {}, changeAt, change = {}, failAt, receipt = {}} = {}) {
  const calls = [];
  const intent = {id: 'pi_fixture', amount: 2100, currency: 'gbp', livemode: false};
  function step(name, status) {
    calls.push(name);
    if (failAt === name) return {error: {message: cardSale.clientSecret}};
    return {paymentIntent: {...intent, status, ...(name === changeAt ? change : {})}};
  }
  const reader = {
    async retrievePaymentIntent(secret) {
      assert.equal(secret, cardSale.clientSecret);
      return step('retrieve', 'requiresPaymentMethod');
    },
    async collectPaymentMethod({paymentIntent, skipTipping, skipDonation}) {
      assert.equal(paymentIntent.status, 'requiresPaymentMethod');
      assert.ok(skipTipping && skipDonation);
      return step('collect', 'requiresConfirmation');
    },
    async confirmPaymentIntent({paymentIntent}) {
      assert.equal(paymentIntent.status, 'requiresConfirmation');
      return step('confirm', 'succeeded');
    },
  };
  async function complete(orderId) {
    calls.push('complete');
    assert.equal(orderId, cardSale.orderId);
    if (failAt === 'complete') throw new Error('Network interrupted');
    return {success: true, state: 'COMPLETED', orderId, emailSent: true, ...receipt};
  }
  return {
    calls,
    run: (method = 'STRIPE_TERMINAL', expected = 2100) =>
      finishDoorSale({...cardSale, ...sale}, method, expected, reader, complete, false, async () => {}, () => {}),
  };
}

test('UK door sale verifies server quote and secret binding before reader access', async () => {
  for (const sale of [
    {totalPence: 2099}, {totalPence: '2100'}, {currency: 'usd'}, {currency: undefined},
    {paymentIntentId: undefined}, {paymentIntentId: 'pi_other'}, {clientSecret: 'pi_fixture_secret_'},
    {orderId: '../other'}, {success: false}, {state: 'PROCESSING'},
  ]) {
    const b = booth({sale});
    await assert.rejects(b.run(), /Check the order/);
    assert.deepEqual(b.calls, []);
  }
  for (const totalPence of [0, 29, 2100.5, 100_000_000]) {
    const b = booth({sale: {totalPence}});
    await assert.rejects(b.run('STRIPE_TERMINAL', totalPence));
    assert.deepEqual(b.calls, []);
  }
});

for (const changeAt of steps.slice(0, 3)) {
  test(`UK door sale stops immediately on changed intent after ${changeAt}`, async () => {
    for (const change of [{id:'pi_other'}, {amount:2099}, {currency:'eur'}, {currency:undefined}, {status:'processing'}, {status:undefined}, {livemode:true}, {livemode:undefined}]) {
      const b = booth({changeAt, change});
      await assert.rejects(b.run(), /Check the order/);
      assert.deepEqual(b.calls, steps.slice(0, steps.indexOf(changeAt) + 1));
    }
  });
}

for (const failAt of steps) {
  test(`interrupted UK door ${failAt} never retries or exposes reader errors`, async () => {
    const b = booth({failAt});
    await assert.rejects(b.run(), error => {
      assert.match(error.message, /order_1.*Check the order/);
      assert.doesNotMatch(error.message, /secret/);
      return true;
    });
    assert.deepEqual(b.calls, steps.slice(0, steps.indexOf(failAt) + 1));
  });
}

test('UK door sale needs a confirmed receipt for the original order', async () => {
  for (const receipt of [{orderId:'order_2'}, {state:'PROCESSING'}, {success:false}]) {
    const b = booth({receipt});
    await assert.rejects(b.run(), /Check the order/);
    assert.deepEqual(b.calls, steps);
  }
  const b = booth();
  assert.equal(await b.run(), true);
  assert.deepEqual(b.calls, steps);
});

test('completed UK replays, free and complimentary sales never trigger another tap', async () => {
  const replay = booth({sale: {state:'COMPLETED', currency:undefined}});
  assert.equal(await replay.run(), false);
  assert.deepEqual(replay.calls, []);
  for (const method of ['FREE', 'COMPLIMENTARY']) {
    const b = booth({sale: {state:'COMPLETED', totalPence:undefined}});
    assert.equal(await b.run(method, 0), false);
    assert.deepEqual(b.calls, []);
    const unexpected = booth();
    await assert.rejects(unexpected.run(method, 0));
    assert.deepEqual(unexpected.calls, []);
  }
});
