import { Buffer } from 'node:buffer';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import * as policy from '../src/lib/native-permission-policy.ts';

const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');
const denied = { granted:false, canAskAgain:true, status:'denied' };
const blocked = { ...denied, canAskAgain:false };
const granted = { granted:true, canAskAgain:true, status:'granted' };
test('passive reads and blocked permissions never invoke native prompts',async()=>{
  let prompts=0;
  const request=async()=>{prompts++;return granted;};
  assert.equal(await policy.resolveDevicePermission(async()=>denied,request,false),'denied');
  assert.equal(await policy.resolveDevicePermission(async()=>blocked,request,true),'blocked');
  assert.equal(prompts,0);
  assert.equal(await policy.resolveDevicePermission(async()=>denied,request,true),'granted');
  assert.equal(prompts,1);
});
test('limited selected library access is respected, unavailable APIs fail closed',async()=>{
  const limited={...granted,accessPrivileges:'limited'};
  assert.equal(policy.permissionState(limited),'limited');
  assert.equal(policy.canUsePermission('limited'),true);
  assert.equal(await policy.resolveDevicePermission(async()=>limited,async()=>{throw Error('unexpected prompt');},true),'limited');
  assert.equal(await policy.resolveDevicePermission(async()=>{throw Error('unsupported');},async()=>granted,true),'unavailable');
  assert.equal(policy.permissionState({...denied,status:'undetermined'}),'not-determined');
});
test('registration and cleanup are ordered and queue recovers after failure',async()=>{
  const queue=policy.createSerialTaskQueue();
  const actions=[];
  const a=queue(async()=>{actions.push('start');await Promise.resolve();actions.push('finish');throw Error('failure');});
  const b=queue(async()=>{actions.push('cleanup');return 2;});
  await assert.rejects(a);assert.equal(await b,2);
  assert.deepEqual(actions,['start','finish','cleanup']);
});

let moduleId=0;
async function mockPush({enabled=true,permission='granted',saved=null,session='active'}={}){
  const calls=[],store=new Map([['outnow_user_session',session]]);
  if(saved)store.set('outnow_expo_push_token',saved);
  const mock={
    Constants:{expoConfig:{extra:{eas:{projectId:'fixture'}}}},Device:{isDevice:true,deviceName:'PRIVATE NAME'},Platform:{OS:'ios'},
    SecureStore:{getItemAsync:async k=>store.get(k)??null,setItemAsync:async(k,v)=>{store.set(k,v)},deleteItemAsync:async k=>{store.delete(k)}},
    apiRequest:async(path,opts)=>{calls.push([path,opts]);return path.endsWith('/settings')?{notifications:{pushNotifications:enabled}}:{success:true};},
    canUsePermission:policy.canUsePermission,createSerialTaskQueue:policy.createSerialTaskQueue,
    getNativeNotifications:async()=>({getExpoPushTokenAsync:async()=>{calls.push(['native-token']);return {data:'ExpoPushToken[fixture]'}}}),
    readNotificationPermission:async(_native,explicit)=>{calls.push(['permission',explicit]);return permission},
  };
  globalThis.__outnowPushFixture=mock;
  const body=read('src/lib/push-notifications.ts').replace(/^import .*;\n/gm,'');
  const src='const {Constants,Device,Platform,SecureStore,apiRequest,canUsePermission,createSerialTaskQueue,getNativeNotifications,readNotificationPermission}=globalThis.__outnowPushFixture;\n'+body;
  const mod=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(src)).toString('base64')+'#'+(++moduleId));
  return {mod,calls,store};
}

test('account opt-out avoids OS permission and token acquisition; deletes only the known device',async()=>{
  const {mod,calls}=await mockPush({enabled:false,saved:'ExpoPushToken[old]'});
  assert.deepEqual(await mod.registerRemotePush('active',true),{state:'account-disabled',registered:false});
  assert.equal(calls.some(([path])=>path==='permission'||path==='native-token'),false);
  const deletion=calls.find(([,opts])=>opts?.method==='DELETE');
  assert.deepEqual(JSON.parse(deletion[1].body),{token:'ExpoPushToken[old]'});
});
test('blocked OS authorization cannot acquire or register a token',async()=>{
  const {mod,calls}=await mockPush({permission:'blocked'});
  assert.deepEqual(await mod.registerRemotePush('active'),{state:'blocked',registered:false});
  assert.deepEqual(calls.map(([path])=>path),['/api/mobile/settings','permission']);
  assert.deepEqual(calls[1],['permission',false]);
});
test('permitted registration never transmits the device name, logout does not disable all devices',async()=>{
  const {mod,calls}=await mockPush({permission:'limited'});
  assert.deepEqual(await mod.registerRemotePush('active',true),{state:'limited',registered:true});
  const request=calls.find(([,opts])=>opts?.method==='POST');
  assert.deepEqual(JSON.parse(request[1].body),{token:'ExpoPushToken[fixture]',platform:'ios'});
  await mod.unregisterRemotePush('active');await mod.unregisterRemotePush('active');
  assert.equal(calls.filter(([,opts])=>opts?.method==='DELETE').length,1);
});
test('stale session cannot request settings, native permission or device token',async()=>{
  const {mod,calls}=await mockPush({session:'different'});
  assert.deepEqual(await mod.registerRemotePush('active',true),{state:'session-changed',registered:false});
  assert.deepEqual(calls,[]);
});
test('native picker and scanner keep permission scope restricted',()=>{
  const picker=read('src/lib/event-image-upload.ts');
  assert.doesNotMatch(picker,/requestMediaLibraryPermissionsAsync|launchCameraAsync/);
  assert.match(picker,/videoExportPreset: ImagePicker.VideoExportPreset.H264_1920x1080/);
  assert.match(read('src/components/event-ticket-scanner.tsx'),/cameraActive&&permission.granted\?<CameraView/);
  const loc=read('src/lib/user-location.ts');
  assert.doesNotMatch(loc,/return\s*\{[^}]*latitude:/s);
  assert.match(loc,/Location.Accuracy.Low/);
  assert.doesNotMatch(read('src/hooks/use-nearby-location.ts'),/getUserLocation\(\).*useFocusEffect/s);
});
test('local reminders are account scoped and do not display ticket details while locked',()=>{
  const reminder=read('src/lib/event-reminders.ts');
  assert.match(reminder,/owner === userId/);
  assert.match(reminder,/if \(!await sameOwner\(userId\)\)/);
  assert.match(reminder,/data: \{ url: '\/customer\/reminders' \}/);
  assert.doesNotMatch(reminder,/title:.*event.title|body:.*event.venue/);
  assert.match(read('src/context/auth-context.tsx'),/disableEventReminders\(\)/);
});
