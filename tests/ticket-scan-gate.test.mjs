import test from 'node:test';
import assert from 'node:assert/strict';
import { createTicketScanGate } from '../src/lib/ticket-scan-gate.ts';

test('a 39-callback native burst sends one request before any React render',async()=>{
  const gate=createTicketScanGate();
  let requests=0, shown=null, count=0;
  let complete;
  const response=new Promise(resolve=>{complete=resolve;});
  async function onBarcodeScanned(){
    if(!gate.tryBegin(0))return;
    try{
      requests++;
      shown=await response;
      if(shown.success)count++;
    }finally{gate.finish(0);}
  }
  const burst=Array.from({length:39},()=>onBarcodeScanned());
  assert.equal(requests,1);
  assert.equal(gate.rearm(0),null);
  complete({success:true,outcome:'VALID'});
  await Promise.all(burst);
  assert.deepEqual(shown,{success:true,outcome:'VALID'});
  assert.equal(count,1);
  await onBarcodeScanned();
  assert.equal(requests,1);
  assert.equal(shown.outcome,'VALID');
});

test('success persists until explicit next-scan action',()=>{
  const gate=createTicketScanGate();
  assert.equal(gate.tryBegin(0),true);
  gate.finish(0);
  assert.equal(gate.tryBegin(0),false);
  assert.equal(gate.rearm(0),1);
  assert.equal(gate.rearm(0),null);
  assert.equal(gate.tryBegin(0),false);
  assert.equal(gate.tryBegin(1),true);
  assert.equal(gate.tryBegin(1),false);
});

test('an already-used rejection still requires explicit rearm',async()=>{
  const gate=createTicketScanGate();
  assert.equal(gate.tryBegin(0),true);
  try{await Promise.reject(new Error('409 ALREADY_USED'));}
  catch(error){assert.match(error.message,/ALREADY_USED/);}
  finally{gate.finish(0);}
  assert.equal(gate.tryBegin(0),false);
  assert.equal(gate.rearm(0),1);
  assert.equal(gate.tryBegin(1),true);
});

test('network errors cannot cause automatic retries after an ambiguous admission',async()=>{
  const gate=createTicketScanGate();
  assert.equal(gate.tryBegin(0),true);
  try{await Promise.reject(new Error('Network disconnected'));}
  catch(error){assert.match(error.message,/Network/);}
  finally{gate.finish(0);}
  assert.equal(gate.tryBegin(0),false);
  assert.equal(gate.rearm(0),1);
});

test('late callbacks and duplicate next taps cannot unlock a current request',()=>{
  const gate=createTicketScanGate();
  assert.equal(gate.rearm(0),null);
  assert.equal(gate.tryBegin(0),true);
  gate.finish(0);
  assert.equal(gate.rearm(0),1);
  assert.equal(gate.tryBegin(0),false);
  assert.equal(gate.tryBegin(1),true);
  gate.finish(0);
  assert.equal(gate.rearm(0),null);
  assert.equal(gate.rearm(1),null);
  gate.finish(1);
  assert.equal(gate.rearm(1),2);
});
