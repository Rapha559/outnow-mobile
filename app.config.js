// Tap builds use an isolated root screen and never subscribe to production updates.
// The app checks these values against the installed update channel before use.
module.exports = ({ config }) => {
  const profile = process.env.EAS_BUILD_PROFILE;
  const mode = process.env.EXPO_PUBLIC_TAP_MODE || 'off';
  if (!['live', 'off', 'device', 'simulated'].includes(mode)) throw Error('Unknown Terminal mode');
  const expected = { production: 'live', 'tap-simulated': 'simulated', 'tap-device': 'device' };
  if (profile && mode !== (expected[profile] || 'off')) throw Error('Incorrect Terminal mode for build profile');
  const qa = mode === 'device' || mode === 'simulated';
  const extra = { ...config.extra, tapMode: mode };
  if (mode === 'off') {
    // Ordinary non-payment builds must still sign before the managed Apple
    // entitlement is granted. Leave all other app capabilities intact.
    const entitlements = { ...config.ios.entitlements };
    delete entitlements['com.apple.developer.proximity-reader.payment.acceptance'];
    return { ...config, extra, ios: { ...config.ios, entitlements } };
  }
  if (!qa) return { ...config, extra };
  // Keep the same App ID for Apple capability validation. No release updates or universal links.
  return {
    ...config, extra, name: mode === 'device' ? 'OutNow Tap Test' : 'OutNow Tap Sim',
    scheme: 'outnow-tap-qa',
    ios: { ...config.ios, associatedDomains: [] },
    android: { ...config.android, intentFilters: [], googleServicesFile: undefined },
    updates: { ...config.updates, enabled: false },
  };
};
