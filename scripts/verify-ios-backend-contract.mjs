import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';

// Runtime release gate. Never fetch credentials or use a configurable URL.
const endpoint="https://www.outnowtickets.com/api/mobile/release-capabilities";
export function releaseReady(d){
 return d?.contractVersion===1 && d?.backendRevision==="IOS_MODERN" &&
 d?.modernApi?.available===true && d?.media?.legacyUploadAvailable===false &&
 d?.media?.secureUpload?.available===true && d?.media?.secureUpload?.policyVersion===4 &&
 d?.media?.secureUpload?.completionAvailable===true;
}
export async function verifyRelease(fetcher=fetch){
 try{
  const r=await fetcher(endpoint,{headers:{accept:"application/json","cache-control":"no-cache"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(12000)});
  if(!r.ok || !releaseReady(await r.json())) throw new Error("locked");
 }catch{throw new Error("Mobile backend release contract is unavailable or locked. Do not create or distribute a store build.");}
}
export function verifyTestFlightProfile(app, eas) {
  const id = '969d4981-87de-4914-8d0a-152ee30f8f54';
  const profile = eas?.build?.testflight;
  if (app?.slug !== 'outnow-mobile' || app.ios?.bundleIdentifier !== 'com.outnowtickets.app' ||
      app.extra?.eas?.projectId !== id || app.updates?.url !== 'https://u.expo.dev/' + id ||
      app.runtimeVersion?.policy !== 'appVersion' || !/^\d+\.\d+\.\d+$/.test(app.version ?? '') ||
      !profile || profile.channel !== 'testflight-ios-' + app.version ||
      profile.channel === eas.build.production?.channel || profile.environment !== 'production' ||
      profile.distribution !== 'store' || profile.developmentClient === true || profile.ios?.simulator === true ||
      profile.autoIncrement !== true || profile.extends !== undefined ||
      (profile.ios?.autoIncrement !== undefined && profile.ios.autoIncrement !== true) ||
      eas.cli?.appVersionSource !== 'remote' || eas.cli?.requireCommit !== true ||
      eas.submit?.testflight?.ios?.ascAppId !== '6826500684') {
    throw new Error('Check the OutNow iOS project identity, store profile, build number source and TestFlight channel.');
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
 const read = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url), 'utf8'));
 if (process.argv.includes('--testflight') || process.env.EAS_BUILD_PROFILE === 'testflight') {
  verifyTestFlightProfile(read('app.json').expo, read('eas.json'));
  console.log('OutNow TestFlight project and store profile matched.');
 }
 const isHook=process.argv.includes("--eas-hook");
 const profile = process.env.EAS_BUILD_PROFILE;
 if (isHook && ['tap-device','tap-simulated'].includes(profile)) {
   const cfg = read('eas.json').build[profile];
   if (cfg?.distribution !== 'internal' || cfg?.environment !== 'preview' || cfg.channel || cfg.extends ||
       cfg.env?.EXPO_NO_CAPABILITY_SYNC !== '1' || cfg.env?.EXPO_PUBLIC_TAP_MODE !== profile.slice(4) || cfg.ios?.simulator !== false ||
       cfg.android?.buildType !== 'apk' || cfg.ios?.distribution || cfg.android?.distribution) {
     throw new Error('The Tap to Pay test profile must remain internal and isolated.');
   }
 }
 // Development/ad hoc builds are not App Store candidate distributions.
 if(process.argv.includes("--testflight") || !isHook || !["development","preview","tap-device","tap-simulated"].includes(process.env.EAS_BUILD_PROFILE ?? "")){
  await verifyRelease();
  console.log("Modern mobile API and secure upload contract advertised.");
 }else{console.log("Non-store build: production compatibility preflight skipped.");}
}
