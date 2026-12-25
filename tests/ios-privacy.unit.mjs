import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(file)=>readFileSync(new URL('../'+file,import.meta.url),'utf8');

test('Apple sends code with identity proof but no server secret',()=>{
  const source=read('src/lib/apple-auth.ts');
  assert.match(source,/authorizationCode:credential\.authorizationCode/);
  assert.match(source,/identityToken:credential\.identityToken/);
  assert.doesNotMatch(source,/APPLE_SIGN_IN_PRIVATE_KEY|APPLE_REVOCATION_ENCRYPTION_KEY/);
});
test('receipt is securely stored and checked after sign-out without a session token',()=>{
  assert.match(read('src/app/settings/[section].tsx'),/SecureStore\.setItemAsync\('outnow\.deletion-receipt'/);
  const receipt=read('src/app/account-deletion-status.tsx');
  assert.match(receipt,/SecureStore\.getItemAsync\(KEY\)/);
  assert.match(receipt,/account\/receipt'.*,\{method:'POST'/);
  assert.doesNotMatch(receipt,/useAuth|sessionToken/);
  assert.match(read('src/app/(tabs)/profile.tsx'),/Account deletion status/);
});
test('privacy preferences and recommendation labels fail closed',()=>{
  assert.match(read('src/app/settings/[section].tsx'),/personalizedRecommendations \?\? false/);
  assert.match(read('src/app/settings/[section].tsx'),/privacyConsentVersion: 1/);
  assert.match(read('src/app/customer/discovery.tsx'),/personalizedRecommendations \? "Recommended for you" : "Popular events"/);
  assert.match(read('src/app/(tabs)/index.tsx'),/data\.personalizedRecommendations===true/);
});
test('optional OS permissions are not automatically requested when entering discovery or authenticating',()=>{
  assert.match(read('src/lib/push-notifications.ts'),/requestPermission = false/);
  assert.match(read('src/lib/native-permission-policy.ts'),/!explicitAction/);
  assert.match(read('src/app/settings/notifications.tsx'),/registerRemotePush\(sessionToken, true\)/);
  assert.match(read('src/context/auth-context.tsx'),/registerRemotePush\(sessionToken, false\)/);
  assert.match(read('src/app/(tabs)/explore.tsx'),/void nearby.request\(\)/);
  assert.doesNotMatch(read('src/app/(tabs)/explore.tsx'),/getUserLocation\(/);
});
