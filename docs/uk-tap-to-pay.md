# UK Box Office Tap to Pay · 1.0.3

The 1.0.3 candidate includes the amount and identity checks from mobile PR #43. The runtime version follows the app version so existing 1.0.2 installs cannot take this update without a new native build. This change does not authorise a store release, update, live test or promoter approval.

## Choose the correct build

| EAS profile | Reader | Server | Distribution |
| --- | --- | --- | --- |
| tap-simulated | Simulated by Stripe | Paired test bridge | Internal release build |
| tap-device | Physical NFC on the phone | Paired test bridge | Internal release build |
| development, preview, testflight | Card collection disabled | Existing application APIs | Existing profiles |
| production | Real payments on eligible events | Existing production APIs | Existing release process |

Live collection requires the native production update channel as well as matching live configuration. A misrouted update with live settings will stop on any other channel. The development, preview and ordinary TestFlight profiles omit the payment entitlement. Keep `EXPO_NO_CAPABILITY_SYNC=1` set when building these profiles to avoid modifying the shared Apple App ID.

The two internal profiles have no update channel, use the preview environment and disable over-the-air downloads. They open the isolated test session before authentication. The location comes from the test service. No production bearer session or customer data is needed. They share the official app identifier for entitlement verification. Use a dedicated test device or a device with no unresolved payments, as installation may replace the regular app. Never delete a pending sale to prepare a test.

## Build and inspect

1. Check the selected commit, dependency lock and project identity. Run `npm ci --ignore-scripts`, `npm run test:tap`, `npx tsc --noEmit`, `npx expo lint`, `node scripts/verify-ios-privacy.mjs --installed --introspect` and `npx expo-doctor`.
2. For iPhone, the Apple team must have [Tap to Pay approval](https://developer.apple.com/documentation/proximityreader/setting-up-the-entitlement-for-tap-to-pay-on-iphone) for `com.outnowtickets.app` and a signing profile allowing payment acceptance for the intended distribution. Register the test device for ad hoc distribution. A development grant alone does not authorise distribution. Keep existing app capabilities intact.
3. From a clean, committed checkout with the correct EAS account and signing credentials, build the required internal profile. Use the first command to rehearse pairing. Use the device builds to exercise the secure payment screen. Keep capability sync disabled during these internal builds.

```bash
EXPO_NO_CAPABILITY_SYNC=1 npx eas-cli@latest build --profile tap-simulated --platform ios
EXPO_NO_CAPABILITY_SYNC=1 npx eas-cli@latest build --profile tap-device --platform ios
EXPO_NO_CAPABILITY_SYNC=1 npx eas-cli@latest build --profile tap-device --platform android
```

4. Verify the actual downloaded artifacts. On macOS the IPA check uses codesign and security. For APK use Android SDK apkanalyzer. An AAB check uses bundletool from PATH or BUNDLETOOL_JAR.

```bash
python3 scripts/verify-tap-artifact.py OutNow.ipa
python3 scripts/verify-tap-artifact.py OutNow.apk
apksigner verify --verbose --print-certs OutNow.apk
```

5. Confirm the APK signer SHA-256 fingerprint matches the Android signing certificate in the intended Expo project before installation. Check the signed IPA, provisioning profile, build number, selected profile and device identity before installation. Confirm that Android starts the dedicated payment process without loading app services, declares NFC, precise location and payment audio, and has no microphone or background-location permission. Keep the app in the foreground. Use only a [Stripe-supported device](https://docs.stripe.com/terminal/payments/setup-reader/tap-to-pay?platform=android).

## Verify one phone at a time

Use the [private test bridge](tap-sandbox-server.md) with a dedicated Stripe sandbox, a GB test location and a fresh synthetic database. Start a fresh session per scenario. Never submit a real card, mobile wallet, production password or customer details. Enter only the private test hostname and the short-lived pairing code. Stop immediately if the ordinary login, real event list, production payment button or an unexpected amount appears.

| Check | Expected result |
| --- | --- |
| Launch | Test-only label and a single synthetic UK admission |
| Device or permission failure | No payment, clear guidance, no bypass |
| Connect | First-use guidance, user-controlled permissions, correct test reader and location |
| Quote | One £10 ticket, £0.50 fee, £10.50 total |
| Collection | Use only a [Stripe contactless test card](https://docs.stripe.com/terminal/references/testing) in the physical test build. Simulated builds need no card |
| Approval | Test confirmation only after the matching server response, one test ticket and three ledger postings |
| Interruption | Reopen and pair with the same bridge. Select **Check original sale**. Never tap twice |
| Decline or unknown result | No success screen. The original sale stays locked while unresolved |
| Reconciliation | Confirm one original test PaymentIntent and no payout, real email or production record |

Record the build, OS, device model, test scenario and result. Exclude payment credentials, pairing codes, raw reader errors and cardholder data. Mark NFC as unverified until a physical test passes separately on each platform. An SDK simulation or generated native project alone cannot certify the phone.

## Original-sale recovery in the ordinary app

Box Office stores only a sale key, total, quantity and optional order ID, scoped to the operator and event in secure device storage. On reopening, **Check original sale** asks the server to reconcile that key using the original seller session. It cannot request a new payment or a new reader secret. A verified completed sale can fulfil the original order and send its receipt. A confirmed cancellation releases the local lock. For a ready but unpaid order use **Interrupted card sales** in web Box Office to review or cancel it. If the outcome is missing, processing, inconsistent or inaccessible, ask Finance to inspect the original order. Do not clear storage or start a replacement payment.

## Pull request builds

The native checks compile the internal device profile on changes to the payment and build files. The iPhone target has signing disabled. The ARM64 Android target uses the disposable Expo template key, omits the Firebase configuration, and checks the final APK permissions. Neither job uploads an application or uses a distribution credential. Always use freshly signed internal builds for device testing.
