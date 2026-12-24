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
if(import.meta.url===new URL(process.argv[1], "file:").href){
 const isHook=process.argv.includes("--eas-hook");
 // Development/ad hoc builds are not App Store candidate distributions.
 if(!isHook || !["development","preview"].includes(process.env.EAS_BUILD_PROFILE ?? "")){
  await verifyRelease();
  console.log("Modern mobile API and secure upload contract advertised.");
 }else{console.log("Non-store build: production compatibility preflight skipped.");}
}
