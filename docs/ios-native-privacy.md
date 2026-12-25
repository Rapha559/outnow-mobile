# iOS Phase 3.1 — native privacy release evidence

Status: draft implementation; source checks are not signed-binary, processor or App Store compliance certification. Do not release or enable production services based on these checks alone.

## Permissions and collection

| Capability | Request and fallback |
| --- | --- |
| Camera | Explicit ticket scan permission; preview and scan callbacks gated to the focused, active route. Denial offers Settings or return to event. |
| Photos/videos | OS picker grants the selected items, without an app request for broad photo-library authorization. Optional EXIF/base64 result fields are disabled. iOS video picker uses H264 1920x1080 export instead of passthrough. This does not prove original-file metadata removal: inspect upload samples in release testing. |
| Location | Discovery requests foreground location only after Near me is selected, uses low accuracy, retains displayed city/region only during the focused screen, and supports manual search. OS reverse geocoding is used. Stripe Tap to Pay separately requires foreground location when connecting; no background-location access. Review provider precision and processing independently. |
| Notifications | Device authorization and account push preference are separate; login/resume never prompts. Provisional authorization is treated as quiet delivery. Selected-device token cleanup on denial, opt-out and sign-out; no new device-name collection. Local reminders are separately opted in, account-owned and generic on lock screen. Older unscoped reminders are cleared on reconciliation; failed cancellation is retried where possible. |
| Face ID | Existing local authentication purpose string, no biometric template access by OutNow. |
| Bluetooth/local network | Retained for Stripe Terminal reader compatibility; no background Bluetooth mode. Verify actual active reader modes and OS prompts on device. |
| Microphone, background location, motion, tracking authorization | No app request; removed unused purpose strings; Android removal rules also guard unused microphone/background-location/motion permissions. |

Settings > Device permissions shows current authorization rather than pretending an app switch controls the OS. User choices can be changed through device Settings. The new client fails closed before requesting a push token if account settings cannot be verified; this is a client guard, not a new server-side registration authorization boundary. Existing server delivery preference checks remain unchanged. Historical server device names, old-client registration behaviour, offline sign-out and token cleanup need separate verification.

## Privacy manifest and SDK evidence

The Expo config generates the app PrivacyInfo.xcprivacy. App collection categories, purposes, linkage, reason codes, direct package versions, production lock graph digest, source SDK manifest fingerprints and pending native/processor review are recorded in config/ios-privacy-inventory.json. The app declares no tracking based on current source review, not a blanket assertion about all provider SDKs/services. No ATT prompt is introduced. Any different native SDK or processor finding requires revising this declaration and the App Store answers before release.

The three app required-reason API categories are backed by React Native/Expo module evidence (user defaults CA92.1, app-container file timestamps C617.1, boot time 35F9.1). Expo FileSystem's own source privacy manifest supplies its SDK wrapper reasons; do not add disk-space or other reason declarations without evidence. Native Pods/XCFrameworks can differ from npm wrappers: React Native/Hermes, Expo native modules and Stripe Terminal's resolved framework version, resources and vendor signatures need archive review. This inventory is not a substitute for inspecting the linked binaries.

Source checks:
```sh
npm ci --ignore-scripts
node scripts/verify-ios-privacy.mjs --installed --introspect
node --experimental-strip-types --test tests/ios-native-privacy.unit.mjs
npx tsc --noEmit
npx expo lint
```

CI guards changes to the production dependency graph, direct SDK versions, captured source manifests, declared privacy categories/reasons and generated native permission configuration. Review a changed dependency rather than blindly accepting new hashes. The archive check must run on macOS against the real release candidate:

```sh
node scripts/verify-ios-privacy.mjs --archive "/path/OutNow.xcarchive/Products/Applications/OutNow.app"
codesign --verify --deep --strict "/path/OutNow.xcarchive/Products/Applications/OutNow.app"
```

Inspect Xcode's privacy report, all resolved Pod versions, framework resource manifests and Apple's applicable SDK signatures. The script verifies the main app's manifest and prints bundled SDK manifest evidence; it cannot prove that every required vendor signature, SDK manifest, API reason or data category is complete. Verify the release Info.plist and entitlements, especially ATS (Expo introspection includes development-template transport settings), associated domains, push capability and Stripe entitlements.

## Release gates deferred to Phases 3–4

- Confirm final App Store Connect privacy answers against actual provider data flows and retention: Stripe Terminal location/device/fraud/payment diagnostics, Stripe/Paystack hosted checkout, Expo/APNs token and Updates data, Cloudinary uploaded media/metadata, account providers, server IP/country inference, analytics consent and legal/payout documents.
- Validate tracking status and disclosure against released binaries, web checkout and all processors, including any SDK diagnostics. Verify vendor signatures and current privacy manifests.
- Real-device matrix: first-use/denied/restricted/limited/blocked permissions; grant and revoke in Settings; foreground/background scanner; manual search without GPS; selected photo/video upload including metadata; push provisional/authorized/denied, account preference changes, device switching/offline logout, legacy reminder cleanup; actual Stripe reader connection in a nonfinancial test environment.
- Native changes require a new iOS binary. Before building the release candidate, select the next app/build version and corresponding runtime version so OTA updates cannot deliver JS requiring missing native capabilities to older binaries. Version/build/runtime unchanged in this draft.
- Do not run EAS production builds, OTA, App Store submission, production database or payments activation as part of Phase 3.1.

Official references:
- https://docs.expo.dev/guides/apple-privacy/
- https://docs.expo.dev/versions/v58.0.0/sdk/imagepicker/
- https://developer.apple.com/support/third-party-SDK-requirements/
- https://developer.apple.com/app-store/app-privacy-details/
- https://developer.apple.com/documentation/bundleresources/privacy_manifest_files
