# iOS 1.0.3 TestFlight release candidate — gated

The source version and app-version-based runtime move from 1.0.2 to 1.0.3; EAS retains remote build number auto-increment. Verify actual App Store Connect latest version/build before requesting a signed build. The new `testflight` EAS profile is store distribution with a separate `testflight-ios-1.0.3` OTA channel, not ad hoc distribution and not automatic store publication. This does **not** create an OTA or App Store release. Existing production profile and Apple app identity are unchanged.

The media picker checks the server's exact versioned capability contract before any picker or signed upload. Missing, malformed, legacy or locked replies fail closed. No downgrade to a public signature. The secure upload completion/immutable URL contract remains required.

Before creating a store build, run `npm run verify:ios-release` from the next candidate commit. It fetches the fixed canonical production capability endpoint without credentials and fails closed if the modern backend/API/secure upload completion are unavailable. The EAS pre-install hook repeats the check for store build profiles; no flag overrides are supplied. This is necessary, not sufficient: validate actual provider and database evidence and physical phone workflows separately. No actual credentials are included or requested.

Use the [isolated UK Tap to Pay profiles](uk-tap-to-pay.md) for Terminal testing. The ordinary TestFlight profile keeps card collection off. Only the payment profiles request Apple's Tap to Pay entitlement. Ordinary development, preview and TestFlight builds omit it. Keep capability sync off for these profiles to preserve existing Apple settings.

Run these commands in an authenticated local terminal.
```sh
npx eas-cli whoami
npx eas-cli project:info
npx eas-cli build:version:get --platform ios
npm run verify:ios-release
# Run only after backend, versions and CI are verified:
EXPO_NO_CAPABILITY_SYNC=1 npx eas-cli build --platform ios --profile testflight
# Once the exact signed build is inspected and approved:
npx eas-cli submit --platform ios --profile testflight
```
Select the exact intended build, never a generic latest build. The submit step only sends to App Store Connect for internal TestFlight, not App Review or public release. Follow the existing signed archive/privacy and physical-device checklist; use authorized synthetic test accounts and avoid live payment or deletion tests.

## Phase 2.1.9E preflight

Use the reviewed mobile commit. Run these read-only checks in the mobile workspace with its dependencies installed. The testflight profile uses the production API, including for a development build pointed at the same API base. Use the designated test promoter and retained synthetic fixtures only. Keep all publication, payment, account deletion, cleanup and escalation actions out of this test.

```sh
git status --short
git rev-parse HEAD
node scripts/verify-ios-backend-contract.mjs --testflight
npx eas-cli whoami
npx eas-cli project:info
npx eas-cli build:version:get --platform ios --profile testflight --non-interactive
npx eas-cli build:list --platform ios --distribution store --app-identifier com.outnowtickets.app --limit 5 --non-interactive
```

Match the project ID to app.json, check App Store Connect app 6826500684, and compare its latest iOS build with EAS remote numbering. A local buildNumber or a successful source check cannot confirm Apple signing. Confirm the intended signing team, distribution certificate, app capabilities and provisioning profile in the existing accounts. Do not rotate credentials, adjust a remote number, create a build or submit automatically during preparation.

The authenticated API check uses a normal test-promoter sign-in and one private PNG and MP4. Verify owner-only delivery after scheduled SCAN, anonymous 404, exact bytes and completion replay. Keep only redacted outcomes. Do not copy customer records or session material. Verify the actual picker, pending covers, gallery replacement and separately authenticated website video preview on an iPhone after the signed build is ready. The app never passes the mobile session to the website. A passing API result alone cannot verify playback, binary entitlements or Apple privacy declarations.
