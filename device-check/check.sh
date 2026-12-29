#!/usr/bin/env bash
# Builds the test app from this checkout's package and runs the device check: check.sh ios|android
set -euo pipefail
leg="$1"
here="$PWD/device-check"
pkg="$PWD/packages/react-native"
out="$RUNNER_TEMP/device-check"
mkdir -p "$out"
export CI=1
app="$RUNNER_TEMP/shell/RnCiShell"
if [[ "${2:-all}" != run ]]; then
  node "$pkg/platform/cli/index.js" create RnCiShell --dir "$RUNNER_TEMP/shell" --package "file:$pkg" --package-manager pnpm
  cp "$here/App.tsx" "$app/App.tsx"
  cd "$app"
  if [[ "$leg" == ios ]]; then
    # React Native's prebuilt core, its default, builds much faster than from source.
    node -e "const fs=require('fs');const p=JSON.parse(fs.readFileSync('package.json','utf8'));p.astryx.ios.prebuiltCore=true;fs.writeFileSync('package.json',JSON.stringify(p,null,2))"
    printf 'nodeLinker: hoisted\n' >> pnpm-workspace.yaml
    rm -rf node_modules ios
    pnpm install --no-frozen-lockfile
    pnpm exec astryx-react-native shell
  fi
  diff "$pkg/src/Slider/Slider.tsx" node_modules/@astryxdesign/react-native/src/Slider/Slider.tsx && echo "The app uses this checkout's Slider."
fi
cd "$app"

if [[ "$leg" == android ]]; then
  if [[ "${2:-all}" != run ]]; then
    cp -R "$here/android/driver" android/driver
    echo "include ':driver'" >> android/settings.gradle
    cd android
    sh ./gradlew --no-daemon :app:assembleRelease :driver:assembleDebugAndroidTest -PreactNativeArchitectures=x86_64
    exit 0
  fi
  adb install -r android/app/build/outputs/apk/release/app-release.apk
  adb install -r -t "$(find android/driver/build -name '*androidTest*.apk' | head -n1)"
  adb logcat -c
  echo "Android $(adb shell getprop ro.build.version.release), API $(adb shell getprop ro.build.version.sdk), $(adb shell getprop ro.product.model)" | tee "$out/device.txt"
  adb shell am instrument -w org.astryx.devicecheck.test/androidx.test.runner.AndroidJUnitRunner | tee "$out/instrument.txt" || true
  adb logcat -d -v raw -s SLIDER:I > "$out/results.txt" || true
  adb logcat -d '*:E' | tail -n 60 > "$out/errors.txt" || true
  adb pull /sdcard/Download "$out/screens" || true
  grep -q '^OK (' "$out/instrument.txt"
  exit
fi

newest="$({ ls -d /Applications/Xcode_[0-9]*.app 2>/dev/null || true; } | grep -E '/Xcode_(2[6-9]|[3-9][0-9])[.0-9]*\.app$' | sort -V | tail -n1)"
export DEVELOPER_DIR="$newest/Contents/Developer"
xcodebuild -version
# Check the test code first: the app takes much longer to build.
sim="$DEVELOPER_DIR/Platforms/iPhoneSimulator.platform/Developer"
for tests in SliderAccessibilityTests SliderTouchTests; do
  xcrun -sdk iphonesimulator swiftc -typecheck -swift-version 5 -module-name "$tests" -target "$(uname -m)-apple-ios16.0-simulator" \
    -F "$sim/Library/Frameworks" -I "$sim/usr/lib" "$here/ios/Record.swift" "$here/ios/$tests.swift" 2>&1 | tee "$out/typecheck.txt" || true
  if grep 'error:' "$out/typecheck.txt" | grep -vq 'no such module'; then exit 1; fi
  echo "Checked $tests"
done
bundle install --quiet
(cd ios && bundle exec pod install)
bundle exec ruby "$here/ios/add-tests.rb" "$app/ios/RnCiShell.xcodeproj" "$here/ios"
eval "$(sed -n '/^ios_simulator() {/,/^}/p' "$here/../.github/scripts/native-swift.sh")"
udid="$(ios_simulator)"
xcrun simctl list devices | grep "$udid" -B0 | tee "$out/device.txt"
xcrun simctl boot "$udid" || true
xcrun simctl bootstatus "$udid"
xcrun simctl getenv "$udid" SIMULATOR_RUNTIME_VERSION | tee -a "$out/device.txt"
args=(-workspace ios/RnCiShell.xcworkspace -scheme SliderDevice -destination "platform=iOS Simulator,id=$udid" -derivedDataPath "$RUNNER_TEMP/derived" -parallel-testing-enabled NO
  ONLY_ACTIVE_ARCH=YES "ARCHS=$(uname -m)" COMPILER_INDEX_STORE_ENABLE=NO)
xcodebuild build-for-testing "${args[@]}" > "$out/build.log" 2>&1 || { grep -E 'error:|fatal|FAILED' "$out/build.log" | head -n 40; tail -n 40 "$out/build.log"; exit 1; }
rm -f "$out/build.log.gz"; gzip "$out/build.log"
TEST_RUNNER_CHECK_DIR="$out" xcodebuild test-without-building "${args[@]}" -resultBundlePath "$out/run.xcresult" 2>&1 | tee "$out/test.log" | grep -E 'RESULT|error:|Test Case|Executed|Failed|TEST ' || true
grep -q 'TEST EXECUTE SUCCEEDED' "$out/test.log"
