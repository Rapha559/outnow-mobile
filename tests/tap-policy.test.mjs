import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

import { pairTapTest, requireTapReader, resolveTapMode } from '../src/lib/tap-policy.ts';

const require = createRequire(import.meta.url);
const config = require('../app.config.js');
const app = require('../app.json').expo;
const eas = require('../eas.json');
const host = 'outnow-tap-qa.example.ts.net';
const pairing = 'a'.repeat(32);
const info = { mode: 'stripe_test', locationId: 'tml_fixture', eventId: 'event1', userId: 'seller1' };
const headers = { 'X-OutNow-Tap-Test': '1' };
const json = value => Response.json(value, { headers });

test('profiles keep live, test and non-payment builds distinct', t => {
  const env = { ...process.env };
  t.after(() => { process.env = env; });
  for (const [profile, cfg] of Object.entries(eas.build)) {
    const mode = cfg.env?.EXPO_PUBLIC_TAP_MODE || 'off';
    process.env = { ...env, EAS_BUILD_PROFILE: profile, EXPO_PUBLIC_TAP_MODE: mode };
    const resolved = config({ config: app });
    assert.equal(resolveTapMode(resolved.extra.tapMode, mode, false, cfg.channel ?? null), mode);
    const entitlement = 'com.apple.developer.proximity-reader.payment.acceptance';
    assert.equal(resolved.ios.entitlements[entitlement], mode === 'off' ? undefined : true);
    assert.equal(resolved.ios.usesAppleSignIn, true);
    if (mode === 'off') assert.equal(cfg.env.EXPO_NO_CAPABILITY_SYNC, '1');
    if (profile.startsWith('tap-')) {
      assert.equal(mode, profile.slice(4));
      assert.equal(resolved.updates.enabled, false);
      assert.deepEqual(resolved.ios.associatedDomains, []);
      assert.deepEqual(resolved.android.intentFilters, []);
      assert.equal(resolved.android.googleServicesFile, undefined);
      assert.equal(cfg.environment, 'preview');
      assert.equal(cfg.env.EXPO_NO_CAPABILITY_SYNC, '1');
      assert.equal(cfg.distribution, 'internal');
      assert.equal(cfg.android.buildType, 'apk');
      assert.equal(cfg.ios.simulator, false);
      assert.equal(cfg.channel, undefined);
      assert.equal(cfg.developmentClient, undefined);
      assert.equal(eas.submit[profile], undefined);
      assert.equal(cfg.env.EXPO_PUBLIC_STRIPE_TERMINAL_LOCATION_ID, undefined);
    }
    if (!profile.startsWith('tap-')) assert.equal(resolved.android.googleServicesFile, app.android.googleServicesFile);
    if (profile !== 'production') {
      process.env.EXPO_PUBLIC_TAP_MODE = 'live';
      assert.throws(() => config({ config: app }));
    }
  }
  assert.equal(resolveTapMode('live','live',true,'production'), 'blocked');
  assert.equal(resolveTapMode('device','live',false,null), 'blocked');
  assert.equal(resolveTapMode(undefined,'live',false,'production'), 'blocked');
  assert.equal(resolveTapMode('live',undefined,false,'production'), 'blocked');
  assert.equal(resolveTapMode('off',undefined,false,null), 'off');
});

test('a mismatched update cannot enable live collection outside a production build', () => {
  for (const channel of [null, undefined, '', 'preview', 'development', eas.build.testflight.channel, 'Production']) {
    assert.equal(resolveTapMode('live', 'live', false, channel), 'blocked');
  }
  for (const mode of ['device', 'simulated']) {
    assert.equal(resolveTapMode(mode, mode, false, ''), mode);
    assert.equal(resolveTapMode(mode, mode, false, 'production'), 'blocked');
    assert.equal(resolveTapMode(mode, mode, false, eas.build.testflight.channel), 'blocked');
  }
  const wiring = readFileSync(new URL('../src/lib/tap-build.ts', import.meta.url), 'utf8');
  assert.match(wiring, /__DEV__, Updates\.channel/);
});

test('only the connected reader in the requested mode and location can collect', () => {
  for (const mode of ['live','simulated','device']) {
    const r = { deviceType:'tapToPay', locationId:info.locationId, simulated:mode==='simulated', livemode:mode==='live' };
    requireTapReader(r,mode,info.locationId);
    for (const patch of [{deviceType:'stripeM2'}, {simulated:!r.simulated}, {livemode:!r.livemode},
      {locationId:'tml_wrong'}, {simulated:undefined}, {livemode:undefined}, {locationId:undefined}]) {
      assert.throws(() => requireTapReader({...r,...patch},mode,info.locationId));
    }
    assert.throws(() => requireTapReader(r,'off',info.locationId));
    assert.throws(() => requireTapReader(null,mode,info.locationId));
  }
});

test('no pairing outside QA or on ambiguous or production origins', async () => {
  let sent = 0;
  for (const bad of ['www.outnowtickets.com','outnow-tap-qa.ts.net',host+'.x',host+'@evil.example',host+'/x',host+'?x',host+':80','user@'+host,'http://'+host]) {
    await assert.rejects(pairTapTest('device',bad,pairing,async()=>{sent++}));
  }
  for (const mode of ['live','off']) await assert.rejects(pairTapTest(mode,host,pairing,async()=>{sent++}));
  await assert.rejects(pairTapTest('device',host,'invalid',async()=>{sent++}));
  assert.equal(sent,0);
});

test('isolation rejects redirect, missing server marker, invalid fixture and errors', async () => {
  for (const response of [Response.redirect('https://www.outnowtickets.com'),Response.json(info),
    json({...info,mode:'live'}),json({...info,eventId:'../../'}),json({...info,locationId:null}),
    new Response('sensitive error',{status:403,headers})]) {
    await assert.rejects(pairTapTest('device',host,pairing,async()=>response), /test session/i);
  }
});

test('device pairing sends only the test code, scopes orders and permits status only', async () => {
  const sent = [];
  const paired = await pairTapTest('device',host,pairing,async(url,options)=>{
    assert.equal(options.headers.Authorization,'Bearer '+pairing);
    assert.equal(options.headers['X-OutNow-Tap-Test'],'1');
    assert.equal(options.redirect,'error');
    assert.equal(options.credentials,'omit');
    assert.equal(new URL(url).host,host);
    sent.push(new URL(url).pathname);
    return json(sent.length===1?info:{success:true});
  });
  const post = body=>({method:'POST',body:JSON.stringify(body)});
  const event = '/api/box-office/events/event1';
  const sales = '/api/box-office/sales';
  const token = '/api/box-office/terminal/connection-token';
  const status = event + '/terminal-recovery';
  const card = {eventId:info.eventId,paymentMethod:'STRIPE_TERMINAL'};
  await paired.request(event);
  await paired.request(token,post({eventId:'event1'}));
  await paired.request(sales,post(card));
  await paired.request(sales+'/order1/complete',{method:'POST'});
  await paired.request(status,post({idempotencyKey:'x'.repeat(20)}));
  for(const [path,options] of [[event+'2'],[sales,post({...card,customerName:'personal'})],[sales,post({...card,paymentMethod:'FREE'})],
    [status,post({orderId:'order1',resume:true})],[token,post({eventId:'other'})],[sales+'/order1/refund',post({})],
    ['/api/mobile/auth/login',post({})],['https://www.outnowtickets.com',post({})]]) {
    await assert.rejects(paired.request(path,options));
  }
  assert.deepEqual(sent,['/api/box-office/tap-test-session',event,token,sales,sales+'/order1/complete',status]);
  assert.doesNotMatch(JSON.stringify(paired), new RegExp(pairing));
});

test('the app root selects the isolated session before production authentication', () => {
  const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');
  const root = read('src/app/_layout.tsx');
  assert.ok(root.includes('<TapTestSession') && root.indexOf('<TapTestSession') < root.indexOf('<AuthProvider>'));
  const checkout = read('src/components/box-office-checkout.tsx');
  assert.doesNotMatch(checkout,/https?:\/\/|\bfetch\(|\bapiRequest\(|process\.env\./);
  assert.match(checkout,/await recovery\.begin/);
  assert.match(checkout,/await recovery\.check/);
  assert.doesNotMatch(checkout,/processPaymentIntent|resume:\s*true/);
});
