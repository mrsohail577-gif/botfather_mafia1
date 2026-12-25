#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
SDK="${ANDROID_SDK_ROOT:-/opt/android-sdk}"
BUILD_TOOLS="$SDK/build-tools/35.0.0"
PLATFORM_JAR="$SDK/platforms/android-35/android.jar"
OUT_DIR="${1:-$ROOT_DIR/build}"
KEYSTORE="${2:-$OUT_DIR/botfather-release.keystore}"
KS_PASS="${KEYSTORE_PASS:-BotfatherMafia2026!}"
KS_ALIAS="botfather"

mkdir -p "$OUT_DIR/compiled" "$OUT_DIR/classes" "$OUT_DIR/dex" "$ROOT_DIR/res/mipmap-xxxhdpi"
cp "$ROOT_DIR/../static/icon-192.png" "$ROOT_DIR/res/mipmap-xxxhdpi/ic_launcher.png"

# 1. Generate release keystore if absent
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" \
    -alias "$KS_ALIAS" \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000 \
    -storepass "$KS_PASS" \
    -keypass "$KS_PASS" \
    -dname "CN=Botfather Mafia, OU=Mobile, O=Botfather, L=London, ST=London, C=GB" >/dev/null 2>&1
fi

# 2. Compile resources & link base APK
"$BUILD_TOOLS/aapt2" compile --dir "$ROOT_DIR/res" -o "$OUT_DIR/compiled/res.zip"
"$BUILD_TOOLS/aapt2" link \
  -o "$OUT_DIR/unsigned.apk" \
  -I "$PLATFORM_JAR" \
  --manifest "$ROOT_DIR/AndroidManifest.xml" \
  --java "$OUT_DIR/gen" \
  "$OUT_DIR/compiled/res.zip"

# 3. Generate AIDL Java stubs & compile Java -> DEX
mkdir -p "$OUT_DIR/gen"
FRAMEWORK_AIDL="$SDK/platforms/android-35/framework.aidl"
"$BUILD_TOOLS/aidl" -p"$FRAMEWORK_AIDL" -I"$ROOT_DIR/aidl" -o"$OUT_DIR/gen" \
  "$ROOT_DIR/aidl/android/support/customtabs/ICustomTabsCallback.aidl"
"$BUILD_TOOLS/aidl" -p"$FRAMEWORK_AIDL" -I"$ROOT_DIR/aidl" -o"$OUT_DIR/gen" \
  "$ROOT_DIR/aidl/android/support/customtabs/ICustomTabsService.aidl"

javac --release 11 -cp "$PLATFORM_JAR" -d "$OUT_DIR/classes" \
  "$ROOT_DIR/src/com/botfather/mafia/MainActivity.java" \
  "$OUT_DIR/gen/com/botfather/mafia/R.java" \
  "$OUT_DIR/gen/android/support/customtabs/ICustomTabsCallback.java" \
  "$OUT_DIR/gen/android/support/customtabs/ICustomTabsService.java"

"$BUILD_TOOLS/d8" --lib "$PLATFORM_JAR" --output "$OUT_DIR/dex" \
  $(find "$OUT_DIR/classes" -name "*.class")

# 4. Pack classes.dex into APK, zipalign, and sign with v1+v2+v3
python3 - "$OUT_DIR/unsigned.apk" "$OUT_DIR/dex/classes.dex" <<'PY'
import sys, zipfile
apk_path, dex_path = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk_path, "a", compression=zipfile.ZIP_DEFLATED) as zf:
    zf.write(dex_path, "classes.dex")
PY

"$BUILD_TOOLS/zipalign" -f -p 4 "$OUT_DIR/unsigned.apk" "$OUT_DIR/aligned.apk"
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-key-alias "$KS_ALIAS" \
  --ks-pass "pass:$KS_PASS" \
  --key-pass "pass:$KS_PASS" \
  --out "$OUT_DIR/botfather-mafia-release.apk" \
  "$OUT_DIR/aligned.apk"

"$BUILD_TOOLS/apksigner" verify --verbose "$OUT_DIR/botfather-mafia-release.apk"

# 5. Extract SHA-256 fingerprint for /.well-known/assetlinks.json
SHA256=$(keytool -list -v -keystore "$KEYSTORE" -alias "$KS_ALIAS" -storepass "$KS_PASS" | awk '/SHA256:/ {print $2; exit}')
echo "APK_PATH=$OUT_DIR/botfather-mafia-release.apk"
echo "APK_SHA256=$SHA256"
