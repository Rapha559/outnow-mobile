// Source/dependency guard, not App Store certification. Run with --installed
// after npm ci; --introspect validates actual Expo plugin output offline.
// --archive /path/to/App.xcarchive/Products/Applications/OutNow.app verifies
// the bundle's own manifest and reports bundled SDK manifests for human review.
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve, relative } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const sha = value => createHash('sha256').update(value).digest('hex');
const config=read('app.json').expo;
const inventory=read('config/ios-privacy-inventory.json');
const packageJson=read('package.json');
const lock=read('package-lock.json');
const manifest=config.ios.privacyManifests;
const expected=config.ios.infoPlist;
const dataTypes = value => value.NSPrivacyCollectedDataTypes || [];
const reasonMap = value => new Map((value.NSPrivacyAccessedAPITypes || []).map(row=>[row.NSPrivacyAccessedAPIType,row.NSPrivacyAccessedAPITypeReasons]));
const required=['NSCameraUsageDescription','NSPhotoLibraryUsageDescription','NSLocationWhenInUseUsageDescription','NSFaceIDUsageDescription','NSBluetoothAlwaysUsageDescription'];
const forbidden=['NSMicrophoneUsageDescription','NSLocationAlwaysUsageDescription','NSLocationAlwaysAndWhenInUseUsageDescription','NSMotionUsageDescription','NSUserTrackingUsageDescription','NSLocationTemporaryUsageDescriptionDictionary'];
function checkPermissionPlist(plist) {
  for(const key of required) assert.equal(plist[key],expected[key],`Missing or changed purpose string: ${key}`);
  for(const key of forbidden) assert.equal(plist[key],undefined,`Unexpected permission: ${key}`);
  for(const mode of ['location','bluetooth-central']) assert.ok(!(plist.UIBackgroundModes||[]).includes(mode),`Unexpected background mode: ${mode}`);
}
function checkManifest(actual) {
  assert.equal(actual.NSPrivacyTracking,false,'Tracking requires a separate explicit review');
  assert.deepEqual(actual.NSPrivacyTrackingDomains||[],[]);
  const map=reasonMap(actual);
  assert.equal(map.size,(actual.NSPrivacyAccessedAPITypes||[]).length,'Duplicate required-reason categories');
  for(const {category,reason} of inventory.requiredReasonEvidence) assert.ok(map.get(category)?.includes(reason),`Missing required reason ${category}: ${reason}`);
  const actualTypes=new Map(dataTypes(actual).map(row=>[row.NSPrivacyCollectedDataType,row]));
  assert.equal(actualTypes.size,dataTypes(actual).length,'Duplicate privacy data type');
  for(const row of inventory.appDataTypes){
    const {reason,...declared}=row;
    assert.ok(reason,`Missing evidence for ${declared.NSPrivacyCollectedDataType}`);
    const value=actualTypes.get(declared.NSPrivacyCollectedDataType);
    assert.ok(value,`Missing data category ${declared.NSPrivacyCollectedDataType}`);
    assert.equal(value.NSPrivacyCollectedDataTypeLinked,declared.NSPrivacyCollectedDataTypeLinked);
    assert.equal(value.NSPrivacyCollectedDataTypeTracking,false);
    assert.deepEqual([...value.NSPrivacyCollectedDataTypePurposes].sort(),[...declared.NSPrivacyCollectedDataTypePurposes].sort());
  }
  assert.equal(actualTypes.size,inventory.appDataTypes.length,'Review and document every new app data category');
}
const productionGraph=Object.entries(lock.packages).filter(([path,v])=>path && !v.dev).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([path,v])=>[path,v.version??null,v.integrity??null,v.resolved??null]);
assert.equal(sha(JSON.stringify(productionGraph)),inventory.productionDependencyDigest,'Production dependency graph changed: review SDK privacy before updating inventory');
assert.deepEqual(Object.keys(packageJson.dependencies).sort(),inventory.packages.map(p=>p.name));
for(const entry of inventory.packages){
  assert.equal(packageJson.dependencies[entry.name],entry.requested,`Review dependency declaration: ${entry.name}`);
  assert.equal(lock.packages['node_modules/'+entry.name]?.version,entry.locked,`Review SDK version: ${entry.name}`);
}
assert.equal(Number(packageJson.dependencies.expo.match(/\d+/)[0]),inventory.expoSdk);
checkPermissionPlist(expected);checkManifest(manifest);
assert.equal(reasonMap(manifest).size,inventory.requiredReasonEvidence.length,'Review newly declared required-reason API categories');
const plugins=new Map(config.plugins.filter(Array.isArray));
const loc=plugins.get('expo-location'),camera=plugins.get('expo-camera'),picker=plugins.get('expo-image-picker'),stripe=plugins.get('@stripe/stripe-terminal-react-native');
for(const name of ['locationAlwaysAndWhenInUsePermission','locationAlwaysPermission','motionUsagePermission','locationFullAccuracyPermission','isIosBackgroundLocationEnabled','isAndroidBackgroundLocationEnabled','isAndroidForegroundServiceEnabled','isAndroidMotionActivityEnabled'])assert.equal(loc[name],false,name);
assert.equal(camera.microphonePermission,false);assert.equal(camera.recordAudioAndroid,false);assert.equal(picker.microphonePermission,false);assert.equal(stripe.bluetoothBackgroundMode,false);
assert.equal(loc.locationWhenInUsePermission,expected.NSLocationWhenInUseUsageDescription);assert.equal(stripe.locationWhenInUsePermission,expected.NSLocationWhenInUseUsageDescription);
for(const key of ['android.permission.RECORD_AUDIO','android.permission.ACCESS_BACKGROUND_LOCATION','android.permission.ACTIVITY_RECOGNITION','com.google.android.gms.permission.ACTIVITY_RECOGNITION'])assert.ok(config.android.blockedPermissions.includes(key),key);
console.log(`Privacy source checks passed: ${inventory.packages.length} direct dependencies, ${inventory.appDataTypes.length} data categories, ${inventory.requiredReasonEvidence.length} required-reason categories.`);

if(process.argv.includes('--installed')){
  for(const entry of inventory.packages)assert.equal(read(join('node_modules',entry.name,'package.json')).version,entry.locked,`Installed SDK changed: ${entry.name}`);
  for(const item of inventory.npmManifestEvidence)assert.equal(sha(readFileSync(item.path)),item.sha256,`SDK privacy manifest changed: ${item.path}`);
  console.log(`Verified ${inventory.npmManifestEvidence.length} source SDK manifest files; native archive still required.`);
}
if(process.argv.includes('--introspect')){
  const generated=JSON.parse(execFileSync(process.execPath,['node_modules/expo/bin/cli','config','--type','introspect','--json'],{encoding:'utf8',env:{...process.env,CI:'1',EXPO_OFFLINE:'1'},maxBuffer:8*1024*1024}));
  checkPermissionPlist(generated._internal.modResults.ios.infoPlist);
  checkManifest(generated.ios.privacyManifests);
  const permissions=generated._internal.modResults.android.manifest.manifest['uses-permission']||[];
  for(const key of config.android.blockedPermissions)assert.ok(permissions.some(item=>item.$['android:name']===key&&item.$['tools:node']==='remove'),`Generated Android removal missing: ${key}`);
  console.log('Expo SDK 58 plugin introspection passed for iOS permission strings, privacy config and Android permission-removal rules.');
}
const archiveArg=process.argv.indexOf('--archive');
if(archiveArg>=0){
  const path=process.argv[archiveArg+1];
  assert.ok(path,'Supply the .app bundle path inside a signed iOS archive');
  const app=resolve(path);
  assert.ok(app.endsWith('.app')&&existsSync(app)&&statSync(app).isDirectory(),'Not an iOS .app bundle');
  const plist=path=>JSON.parse(execFileSync('plutil',['-convert','json','-o','-',path],{encoding:'utf8'}));
  checkPermissionPlist(plist(join(app,'Info.plist')));
  checkManifest(plist(join(app,'PrivacyInfo.xcprivacy')));
  const found=[];
  function walk(dir){
    for(const entry of readdirSync(dir,{withFileTypes:true})){
      const p=join(dir,entry.name);
      if(entry.isDirectory()) walk(p);else if(entry.isFile()&&entry.name==='PrivacyInfo.xcprivacy')found.push(p);
    }
  }
  walk(app);
  for(const file of found){
    const value=plist(file);
    assert.notEqual(value.NSPrivacyTracking,true,`Unexpected SDK tracking: ${relative(app,file)}`);
    assert.deepEqual(value.NSPrivacyTrackingDomains||[],[],`Unexpected tracking domains: ${relative(app,file)}`);
    assert.ok(!dataTypes(value).some(row=>row.NSPrivacyCollectedDataTypeTracking===true),`Unexpected SDK tracking data: ${relative(app,file)}`);
    console.log(relative(app,file),JSON.stringify({reasons:value.NSPrivacyAccessedAPITypes||[],dataTypes:dataTypes(value)}));
  }
  assert.ok(found.length>1,'No separate bundled SDK privacy manifest found; investigate native packaging');
  console.log('Bundle checks passed. Independently verify every required native SDK manifest, signatures/developer identity, actual data flows and final App Store privacy labels in Xcode.');
}
