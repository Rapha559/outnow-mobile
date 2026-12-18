import test from 'node:test';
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
