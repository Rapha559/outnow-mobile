import plistlib
import runpy
import subprocess
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

verify = runpy.run_path(str(Path(__file__).with_name("verify-tap-artifact.py")))
TAP = "com.apple.developer.proximity-reader.payment.acceptance"
MANIFEST = """<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="com.outnowtickets.app" android:versionName="1.0.3">
    <uses-permission android:name="android.permission.NFC"/>
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION"/>
    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS"/>
</manifest>"""


class ArtifactChecks(unittest.TestCase):
    def setUp(self):
        self.info = {"CFBundleIdentifier": "com.outnowtickets.app", "CFBundleShortVersionString": "1.0.3"}
        self.signed = {TAP: True, "application-identifier": "TEAM.com.outnowtickets.app"}
        self.profile = {"Entitlements": dict(self.signed), "ExpirationDate": datetime.max}

    def test_matching_apple_entitlements_and_android_manifest(self):
        verify["check_ios"](self.info, self.signed, self.profile)
        verify["check_android"](MANIFEST)

    @patch("subprocess.run")
    def test_ipa_checks_signature_before_decoding_both_entitlements(self, run):
        def extract(args, **kwargs):
            if args[0] == "ditto":
                app = Path(args[-1]) / "Payload" / "OutNow.app"
                app.mkdir(parents=True)
                (app / "Info.plist").write_bytes(plistlib.dumps(self.info))
            if "--verify" in args and not valid:
                raise subprocess.CalledProcessError(1, args)
            data = self.profile if args[0] == "security" else self.signed
            return subprocess.CompletedProcess(args, 0, stdout=plistlib.dumps(data))

        run.side_effect = extract
        valid = True
        verify["verify_ipa"](Path("test.ipa"))
        valid = False
        with self.assertRaises(subprocess.CalledProcessError):
            verify["verify_ipa"](Path("test.ipa"))

    def test_both_apple_authorizations_must_be_true(self):
        for changes in ({TAP: False}, {TAP: "true"}, {"application-identifier": "OTHER.com.outnowtickets.app"}):
            altered = {**self.signed, **changes}
            with self.assertRaises(ValueError):
                verify["check_ios"](self.info, altered, self.profile)
            with self.assertRaises(ValueError):
                verify["check_ios"](self.info, self.signed, {**self.profile, "Entitlements": altered})

    def test_expired_profile_and_wrong_ios_target(self):
        self.profile["ExpirationDate"] = datetime.min
        with self.assertRaisesRegex(ValueError, "Expired"):
            verify["check_ios"](self.info, self.signed, self.profile)
        for key in self.info:
            with self.assertRaisesRegex(ValueError, "Wrong iOS"):
                verify["check_ios"]({**self.info, key: "wrong"}, self.signed, self.profile)

    def test_wrong_android_target_or_missing_permission(self):
        for item in ("1.0.3", "com.outnowtickets.app", "NFC", "ACCESS_FINE_LOCATION", "MODIFY_AUDIO_SETTINGS"):
            with self.subTest(item=item), self.assertRaises(ValueError):
                verify["check_android"](MANIFEST.replace(item, "wrong"))

    def test_limited_or_excessive_permissions(self):
        with self.assertRaises(ValueError):
            verify["check_android"](MANIFEST.replace('LOCATION"', 'LOCATION" android:maxSdkVersion="30"'))
        for item in ("RECORD_AUDIO", "ACCESS_BACKGROUND_LOCATION"):
            extra = f'<uses-permission-sdk-23 android:name="android.permission.{item}"/>'
            with self.assertRaises(ValueError):
                verify["check_android"](MANIFEST.replace("</manifest>", extra + "</manifest>"))
