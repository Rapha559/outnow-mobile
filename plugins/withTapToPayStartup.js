const { withMainApplication } = require('expo/config-plugins');

const guard = 'if (TapToPay.isInTapToPayProcess()) { return }';
const delegate = 'TerminalApplicationDelegate.onCreate(this)';

// Register first in app.json. Expo runs MainApplication mods in reverse order,
// so this checks Stripe's output after both of its startup hooks have run.
module.exports = function withTapToPayStartup(config) {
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
