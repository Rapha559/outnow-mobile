// The session bearer must never be attached to a promoter-supplied URL.
export function isPrivateMediaUrl(uri:string, trustedOrigin:string) {
  try {
    const u=new URL(uri);
    return u.origin===trustedOrigin && u.protocol==="https:"&&!u.username&&!u.password&&!u.search&&!u.hash&&
      /^\/api\/moderation\/media\/(image|video)\/upload\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(u.pathname);
  }catch{return false;}
}
export function privateMediaSource(uri:string,sessionToken:string|null|undefined,trustedOrigin:string) {
  return sessionToken&&isPrivateMediaUrl(uri,trustedOrigin)?{uri,headers:{Authorization:`Bearer ${sessionToken}`}}:{uri};
}
