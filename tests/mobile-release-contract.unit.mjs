import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {secureMobileMediaReady} from '../src/lib/mobile-release-capabilities.ts';
import {releaseReady,verifyRelease} from '../scripts/verify-ios-backend-contract.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const modern={contractVersion:1,backendRevision:'IOS_MODERN',modernApi:{available:true},media:{legacyUploadAvailable:false,secureUpload:{available:true,policyVersion:4,completionAvailable:true}}};
test('client and store build preflight require exact modern contract without any legacy fallback',()=>{
 for(const d of [null,{},[],{...modern,contractVersion:2},{...modern,backendRevision:'LEGACY'},{...modern,modernApi:{available:false}},{...modern,media:{...modern.media,legacyUploadAvailable:true}},{...modern,media:{...modern.media,secureUpload:{...modern.media.secureUpload,policyVersion:'4'}}},{...modern,media:{...modern.media,secureUpload:{...modern.media.secureUpload,completionAvailable:false}}}]){
  assert.equal(secureMobileMediaReady(d),false);
  assert.equal(releaseReady(d),false);
 }
 assert.equal(secureMobileMediaReady(modern),true);assert.equal(releaseReady(modern),true);
});
test('build preflight denies missing or locked backend, follows no redirect and sends no credentials',async()=>{
 const mock=(d,ok=true)=>async(url,options)=>{assert.equal(url,'https://www.outnowtickets.com/api/mobile/release-capabilities');assert.equal(options.redirect,'error');assert.equal(options.headers.authorization,undefined);return {ok,json:async()=>d};};
 await verifyRelease(mock(modern));
 for(const f of [mock({}),mock(modern,false),async()=>{throw Error('network');}])await assert.rejects(verifyRelease(f),/locked/);
});
test('photo and video capability check precedes picker and signed upload; separate TestFlight OTA channel',()=>{
 const upload=read('src/lib/event-image-upload.ts'),app=JSON.parse(read('app.json')),eas=JSON.parse(read('eas.json')),pkg=JSON.parse(read('package.json')),lock=JSON.parse(read('package-lock.json'));
 assert.equal((upload.match(/await assertSecureMediaReady\(\)/g)||[]).length,2);
 for(const entry of ['async function pickAndUploadImage','export async function pickAndUploadEventMedia']){
  const body=upload.slice(upload.indexOf(entry));assert.ok(body.indexOf('await assertSecureMediaReady()')<body.indexOf('launchImageLibraryAsync'));
 }
 assert.match(upload,/uploadPolicyVersion: 4/);assert.match(upload,/url: verified.url/);assert.doesNotMatch(upload,/url: data.secure_url/);
 assert.equal(app.expo.version,'1.0.2');assert.equal(pkg.version,app.expo.version);assert.equal(lock.version,pkg.version);assert.equal(lock.packages[''].version,pkg.version);
 assert.equal(app.expo.runtimeVersion.policy,'appVersion');assert.notEqual(eas.build.production.channel,eas.build.testflight.channel);
 assert.equal(eas.build.testflight.distribution,'store');assert.equal(eas.build.testflight.autoIncrement,true);assert.equal(eas.cli.appVersionSource,'remote');
 assert.match(pkg.scripts['eas-build-pre-install'],/verify-ios-backend-contract/);
});
