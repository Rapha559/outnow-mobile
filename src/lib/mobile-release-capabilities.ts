// The released app must never downgrade v4 uploads to legacy public signing.
export function secureMobileMediaReady(value:unknown):boolean {
  if (!value || typeof value!=="object") return false;
  const contract=value as {contractVersion?:unknown;backendRevision?:unknown;modernApi?:{available?:unknown};media?:{legacyUploadAvailable?:unknown;secureUpload?:{available?:unknown;policyVersion?:unknown;completionAvailable?:unknown}}};
  return contract.contractVersion===1 && contract.backendRevision==="IOS_MODERN" &&
    contract.modernApi?.available===true && contract.media?.legacyUploadAvailable===false &&
    contract.media?.secureUpload?.available===true && contract.media.secureUpload.policyVersion===4 &&
    contract.media.secureUpload.completionAvailable===true;
}
