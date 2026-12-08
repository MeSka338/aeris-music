#!/bin/sh
# Run against an already booted iOS simulator; keeps the user's music app untouched.
set -eu
cd "$(dirname "$0")/.."
audio_check_dir=$(mktemp -d "${TMPDIR:-/tmp}/aeris-audio-check.XXXXXX")
audio_check_app="$audio_check_dir/AerisAudioCheck.app"
mkdir -p "$audio_check_app"
cp tests/fixtures/native-audio-contract.json "$audio_check_app/"
audio_check_device=${AERIS_TEST_SIMULATOR:-booted}
audio_check_bundle=org.aeris.native-audio-check
trap 'xcrun simctl terminate "$audio_check_device" "$audio_check_bundle" >/dev/null 2>&1 || true; xcrun simctl uninstall "$audio_check_device" "$audio_check_bundle" >/dev/null 2>&1 || true; rm -rf "$audio_check_dir"' EXIT
cat > "$audio_check_app/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>org.aeris.native-audio-check</string>
<key>CFBundleExecutable</key><string>AudioCheck</string>
<key>CFBundleName</key><string>AudioCheck</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>UIApplicationSceneManifest</key><dict>
<key>UIApplicationSupportsMultipleScenes</key><false/>
<key>UISceneConfigurations</key><dict><key>UIWindowSceneSessionRoleApplication</key><array><dict>
<key>UISceneConfigurationName</key><string>Default</string>
<key>UISceneDelegateClassName</key><string>AudioCheckScene</string>
</dict></array></dict></dict>
<key>UIBackgroundModes</key><array><string>audio</string></array>
<key>CFBundleSupportedPlatforms</key><array><string>iPhoneSimulator</string></array>
<key>UIDeviceFamily</key><array><integer>1</integer><integer>2</integer></array>
</dict></plist>
PLIST
xcrun --sdk iphonesimulator clang++ -fobjc-arc -fblocks -target arm64-apple-ios15.0-simulator -isysroot "$(xcrun --sdk iphonesimulator --show-sdk-path)" tests/native-audio-ios.mm src-tauri/ios/NativeAudio.mm -framework Foundation -framework UIKit -framework AVFoundation -framework MediaPlayer -framework QuartzCore -o "$audio_check_app/AudioCheck"
codesign --force --sign - "$audio_check_app"
xcrun simctl install "$audio_check_device" "$audio_check_app"
xcrun simctl launch "$audio_check_device" "$audio_check_bundle"
audio_check_container=$(xcrun simctl get_app_container "$audio_check_device" "$audio_check_bundle" data)
for audio_check_attempt in $(seq 1 30); do
  if [ -f "$audio_check_container/Documents/result.json" ]; then
    cat "$audio_check_container/Documents/result.json"
    /usr/bin/grep -q '"status" : "passed"' "$audio_check_container/Documents/result.json"
    exit $?
  fi
  sleep 1
done
echo 'error: Native audio simulator check timed out' >&2
exit 1
