"""Read-only Tap to Pay checks for an OutNow pre-upload IPA, APK or AAB."""

import argparse
import os
import plistlib
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

APP_ID = "com.outnowtickets.app"
VERSION = "1.0.3"
TAP = "com.apple.developer.proximity-reader.payment.acceptance"
ANDROID = "{http://schemas.android.com/apk/res/android}"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def run(*args):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE).stdout


def check_ios(info, signed, profile):
    require(info["CFBundleIdentifier"] == APP_ID, "Wrong iOS bundle identifier")
    require(info["CFBundleShortVersionString"] == VERSION, "Wrong iOS version")
    allowed = profile["Entitlements"]
    for source, values in (("signature", signed), ("provisioning profile", allowed)):
        require(values.get(TAP) is True, f"Tap to Pay missing or disabled in {source}")
    identifier = signed["application-identifier"]
    prefix, _, bundle = identifier.partition(".")
    require(prefix and bundle == APP_ID and identifier == allowed["application-identifier"],
            "Signed app and profile must match the explicit App ID")
    # plistlib returns naive UTC datetimes by default.
    require(profile["ExpirationDate"] > datetime.now(timezone.utc).replace(tzinfo=None),
            "Expired provisioning profile")


def verify_ipa(path):
    with tempfile.TemporaryDirectory() as folder:
        run("ditto", "-x", "-k", path, folder)
        apps = list((Path(folder) / "Payload").glob("*.app"))
        require(len(apps) == 1, "Expected exactly one top-level iOS app")
        app = apps[0]
        run("codesign", "--verify", "--deep", "--strict", app)
        signed = run("codesign", "--display", "--entitlements", "-", "--xml", app)
        profile = run("security", "cms", "-D", "-i", app / "embedded.mobileprovision")
        check_ios(plistlib.loads((app / "Info.plist").read_bytes()),
                  plistlib.loads(signed), plistlib.loads(profile))


def check_android(xml):
    manifest = ET.fromstring(xml)
    require(manifest.get("package") == APP_ID, "Wrong Android package")
    require(manifest.get(ANDROID + "versionName") == VERSION, "Wrong Android version")
    required = {"android.permission." + p for p in ("NFC", "ACCESS_FINE_LOCATION", "MODIFY_AUDIO_SETTINGS")}
    forbidden = {"android.permission.RECORD_AUDIO", "android.permission.ACCESS_BACKGROUND_LOCATION"}
    for node in manifest:
        if node.tag in ("uses-permission", "uses-permission-sdk-23", "uses-permission-sdk-m"):
            name = node.get(ANDROID + "name")
            require(name not in forbidden, f"Unexpected permission: {name}")
            if ANDROID + "maxSdkVersion" not in node.attrib:
                required.discard(name)
    require(not required, f"Missing or SDK-limited permissions: {', '.join(sorted(required))}")


def verify(path):
    require(path.is_file(), "Expected an existing build artifact")
    extension = path.suffix.lower()
    if extension == ".ipa":
        verify_ipa(path)
    elif extension == ".apk":
        check_android(run("apkanalyzer", "manifest", "print", path))
    elif extension == ".aab":
        jar = os.environ.get("BUNDLETOOL_JAR")
        tool = ["java", "-jar", jar] if jar else ["bundletool"]
        check_android(run(*tool, "dump", "manifest", f"--bundle={path}", "--module=base"))
    else:
        raise ValueError("Expected an IPA, APK or AAB")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("artifact", type=Path)
    artifact = parser.parse_args().artifact.resolve()
    try:
        verify(artifact)
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError,
            ET.ParseError, plistlib.InvalidFileException) as error:
        parser.exit(1, f"Tap to Pay artifact check failed: {error}\n")
    scope = "signature and profile entitlements" if artifact.suffix.lower() == ".ipa" else "merged base manifest"
    print(f"PASS {APP_ID} {VERSION} — {scope}. Physical payment testing still required.")
