import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { expo } = require('../app.json');
const withStartup = require('../plugins/withTapToPayStartup.js');
const withTerminal = require('@stripe/stripe-terminal-react-native/app.plugin.js').default;
const stripe = expo.plugins.find(
  (entry) => Array.isArray(entry) && entry[0] === '@stripe/stripe-terminal-react-native'
);

const guard = 'if (TapToPay.isInTapToPayProcess()) { return }';
const delegate = 'TerminalApplicationDelegate.onCreate(this)';
// This is the state after Stripe's Android dangerous mod, before the
// MainApplication mods insert the imports and the delegate.
const template = `import com.facebook.react.ReactApplication
class MainApplication : Application(), ReactApplication {
  override fun onCreate() {
    super.onCreate()
    ${guard}
    loadReactNative(this)
  }
}`;

async function run(config, contents, language = 'kt') {
  const result = await config.mods.android.mainApplication({
    modRequest: {},
    modResults: { contents, language },
  });
  return result.modResults.contents;
}

test('the iOS target requests Tap to Pay and keeps Sign in with Apple', () => {
  assert.equal(expo.ios.entitlements['com.apple.developer.proximity-reader.payment.acceptance'], true);
  assert.equal(expo.ios.usesAppleSignIn, true);
});

test('Android requests payment audio control without microphone or background location', () => {
  assert.ok(expo.android.permissions.includes('android.permission.MODIFY_AUDIO_SETTINGS'));
  for (const name of ['RECORD_AUDIO', 'ACCESS_BACKGROUND_LOCATION']) {
    assert.ok(expo.android.blockedPermissions.includes(`android.permission.${name}`));
  }
});

test('internal releases have room for R8 without changing store build settings', async () => {
  for (const tapMode of ['device', 'simulated']) {
    const apply = withStartup({ extra: { tapMode } }).mods.android.gradleProperties;
    const heap = { type: 'property', key: 'org.gradle.jvmargs', value: '-Xmx2048m' };
    const r8 = { type: 'property', key: 'android.enableMinifyInReleaseBuilds', value: 'true' };
    const { modResults } = await apply({ modRequest: {}, modResults: [heap, r8] });
    assert.equal(modResults.length, 2);
    assert.match(heap.value, /-Xmx6144m/);
    assert.equal(r8.value, 'true');
  }
  assert.equal(withStartup({ extra: { tapMode: 'live' } }).mods.android.gradleProperties, undefined);
});

test('the installed Stripe plugin and OutNow guard run in the required order', async () => {
  assert.equal(expo.plugins[0], './plugins/withTapToPayStartup.js');
  assert.equal(stripe[1].tapToPayCheck, true);
  assert.equal(stripe[1].appDelegate, true);
  const config = withTerminal(withStartup({}), stripe[1]);
  const generated = await run(config, template);
  assert.ok(generated.includes(`super.onCreate()\n    ${guard}\n    ${delegate}\n    loadReactNative(this)`));
  assert.equal(await run(config, generated), generated);
});

test('prebuild stops on missing, duplicate, or unexpectedly placed initialization hooks', async () => {
  const config = withStartup({});
  const generated = await run(withTerminal({}, stripe[1]), template);
  for (const malformed of [
    generated.replace(guard, ''),
    generated.replace(delegate, ''),
    generated.replace(guard, `${guard}\n    ${guard}`),
    generated.replace(delegate, `${delegate}\n    ${delegate}`),
    generated.replace('super.onCreate()', 'super.onCreate()\n    unexpectedStartup()'),
    generated.replace('import com.stripeterminalreactnative.TapToPay', ''),
  ]) {
    await assert.rejects(run(config, malformed), /Unexpected Tap to Pay startup/);
  }
  await assert.rejects(run(config, generated, 'java'), /Unexpected Tap to Pay startup/);
});

test('merged permissions retain foreground location past API 30 without overriding app restrictions', async () => {
  const apply = withStartup({}).mods.android.manifest;
  const run = async (attrs) => {
    const manifest = { $: {}, 'uses-permission': [{ $: attrs }] };
    await apply({ modRequest: {}, modResults: { manifest } });
    return attrs;
  };
  const name = { 'android:name': 'android.permission.ACCESS_FINE_LOCATION' };
  const attrs = { ...name, 'tools:remove': 'android:usesPermissionFlags' };
  await run(attrs);
  await run(attrs);
  assert.equal(attrs['tools:remove'], 'android:usesPermissionFlags,android:maxSdkVersion');
  for (const invalid of [{}, { ...name, 'android:maxSdkVersion': '30' }, { ...name, 'tools:node': 'remove' }]) {
    await assert.rejects(run(invalid), /foreground location/);
  }
});
