const { withAndroidManifest, withGradleProperties, withMainApplication } = require('expo/config-plugins');

const guard = 'if (TapToPay.isInTapToPayProcess()) { return }';
const delegate = 'TerminalApplicationDelegate.onCreate(this)';

// Register first in app.json. Expo runs MainApplication mods in reverse order,
// so this checks Stripe's output after both of its startup hooks have run.
module.exports = function withTapToPayStartup(config) {
  // The template's 2 GiB heap runs out while optimising the test release.
  // Keep R8 enabled. Use the same memory budget in CI and internal EAS builds.
  if (['device', 'simulated'].includes(config.extra?.tapMode)) {
    config = withGradleProperties(config, (mod) => {
      const key = 'org.gradle.jvmargs';
      const value = '-Xmx6144m -XX:MaxMetaspaceSize=1024m';
      const args = mod.modResults.find((item) => item.type === 'property' && item.key === key);
      if (args) args.value = value;
      else mod.modResults.push({ type: 'property', key, value });
      return mod;
    });
  }
  // Stripe core declares a location permission capped at API 30. Preserve the
  // app's explicit foreground request when Gradle merges the SDK manifests.
  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    const permission = manifest['uses-permission']?.find(
      (entry) => entry.$['android:name'] === 'android.permission.ACCESS_FINE_LOCATION'
    );
    if (!permission || permission.$['android:maxSdkVersion'] || permission.$['tools:node'] === 'remove') {
      throw new Error('Check the foreground location declaration for Tap to Pay.');
    }
    manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    const remove = (permission.$['tools:remove'] || '').split(',').map((s) => s.trim()).filter(Boolean);
    permission.$['tools:remove'] = [...new Set([...remove, 'android:maxSdkVersion'])].join(',');
    return mod;
  });
  return withMainApplication(config, (mod) => {
    const file = mod.modResults;
    const lines = file.contents.split('\n');
    const statements = lines.map((line) => line.trim());
    const onCreate = 'override fun onCreate() {';
    const start = statements.indexOf(onCreate);
    const hooks = statements.slice(start + 2, start + 4);
    const required = [
      'import com.stripeterminalreactnative.TapToPay',
      'import com.stripeterminalreactnative.TerminalApplicationDelegate',
      onCreate,
      'super.onCreate()',
      guard,
      delegate,
    ];

    // Only accept the known Kotlin template. Never move initialization across
    // unrelated code or silently ship a build missing either Stripe hook.
    if (
      file.language !== 'kt' ||
      required.some((line) => statements.filter((value) => value === line).length !== 1) ||
      statements[start + 1] !== 'super.onCreate()' ||
      !hooks.includes(guard) ||
      !hooks.includes(delegate)
    ) {
      throw new Error(
        'Unexpected Tap to Pay startup in MainApplication.kt. Check the Expo template and Stripe Terminal plugin.'
      );
    }

    if (hooks[0] === delegate) {
      [lines[start + 2], lines[start + 3]] = [lines[start + 3], lines[start + 2]];
      file.contents = lines.join('\n');
    }
    return mod;
  });
};
