import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { verifyTestFlightProfile } from '../scripts/verify-ios-backend-contract.mjs';

const path = fileURLToPath(new URL('../scripts/verify-ios-backend-contract.mjs', import.meta.url));
const read = p => JSON.parse(readFileSync(new URL('../' + p,import.meta.url),'utf8'));
const expo = read('app.json').expo;
const eas = read('eas.json');
test('TestFlight targets the intended store app with its own channel and remote build number',()=>{
  verifyTestFlightProfile(expo,eas);
  for (const f of [
    a=>a.ios.bundleIdentifier='invalid',
    a=>a.extra.eas.projectId='other',
    a=>a.updates.url='https://invalid.example/',
    a=>a.runtimeVersion.policy='nativeVersion',
    (a,e)=>e.build.testflight.environment='preview',
    (a,e)=>e.build.testflight.distribution='internal',
    (a,e)=>e.build.testflight.channel=e.build.production.channel,
    (a,e)=>e.build.testflight.ios={simulator:true},
    (a,e)=>e.build.testflight.autoIncrement=false,
    (a,e)=>e.submit.testflight.ios.ascAppId='invalid',
    (a,e)=>e.cli.appVersionSource='local',
  ]) {
    const [a,e]=structuredClone([expo,eas]);
    f(a,e);
    assert.throws(()=>verifyTestFlightProfile(a,e),/TestFlight/);
  }
});

test('direct command and TestFlight hook run the live check and fail closed on locked responses',()=>{
  // A local fetch stand-in keeps this CI test independent of live data.
  const stub = 'globalThis.fetch=async()=>{console.log("CHECK_CALLED");return Response.json({backendRevision:"LEGACY"})}';
  const loader='data:text/javascript;base64,'+Buffer.from(stub).toString('base64');
  for (const [profile,args,skip] of [
    ['testflight',['--eas-hook'],false],['production',['--eas-hook'],false],
    ['preview',['--eas-hook'],true],['tap-device',['--eas-hook'],true],['tap-simulated',['--eas-hook'],true],['preview',['--testflight'],false],['',[],false]
  ]){
    const r=spawnSync(process.execPath,['--import',loader,path,...args],{
      env:{...process.env,EAS_BUILD_PROFILE:profile},encoding:'utf8',timeout:15000
    });
    assert.ifError(r.error);
    if (skip) {
      assert.equal(r.status,0);assert.doesNotMatch(r.stdout,/CHECK_CALLED/);
    } else {
      assert.equal(r.status,1);assert.match(r.stdout,/CHECK_CALLED/);assert.match(r.stderr,/locked/);
    }
    if (profile==='testflight'||args.includes('--testflight')) assert.match(r.stdout,/store profile matched/);
  }
});
