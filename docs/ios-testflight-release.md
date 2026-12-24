# iOS 1.0.2 TestFlight release candidate — gated

The source version and app-version-based runtime move from 1.0.1 to 1.0.2; EAS retains remote build number auto-increment. Verify actual App Store Connect latest version/build before requesting a signed build. The new `testflight` EAS profile is store distribution with a separate `testflight-ios-1.0.2` OTA channel, not ad hoc distribution and not automatic store publication. This does **not** create an OTA or App Store release. Existing production profile and Apple app identity are unchanged.

The media picker checks the server's exact versioned capability contract before any picker or signed upload. Missing, malformed, legacy or locked replies fail closed. No downgrade to a public signature. The secure upload completion/immutable URL contract remains required.

Before creating a store build, run `npm run verify:ios-release` from the next candidate commit. It fetches the fixed canonical production capability endpoint without credentials and fails closed if the modern backend/API/secure upload completion are unavailable. The EAS pre-install hook repeats the check for store build profiles; no flag overrides are supplied. This is necessary, not sufficient: validate actual provider and database evidence and physical phone workflows separately. No actual credentials are included or requested.

In an authenticated local terminal:
```sh
npx eas-cli whoami
npx eas-cli project:info
npx eas-cli build:version:get --platform ios
npm run verify:ios-release
# Run only after backend, versions and CI are verified:
npx eas-cli build --platform ios --profile testflight
# Once the exact signed build is inspected and approved:
npx eas-cli submit --platform ios --profile testflight
```
Select the exact intended build, never a generic latest build. The submit step only sends to App Store Connect for internal TestFlight, not App Review or public release. Follow the existing signed archive/privacy and physical-device checklist; use authorized synthetic test accounts and avoid live payment or deletion tests.
