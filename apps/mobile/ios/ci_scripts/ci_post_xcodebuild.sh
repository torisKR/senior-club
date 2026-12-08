#!/bin/bash
set -euo pipefail

# This hook is also invoked for actions that do not produce an archive.
[[ -n "${CI_ARCHIVE_PATH:-}" && -d "$CI_ARCHIVE_PATH" ]] || exit 0
ios_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
source "$ios_dir/.xcode.env.senior-club"
shopt -s nullglob
apps=("$CI_ARCHIVE_PATH"/Products/Applications/*.app)
if [[ "${#apps[@]}" != 1 ]]; then
  echo "error: Expected one iOS application in the archive" >&2
  exit 1
fi
app="${apps[0]}"
plist="$app/Info.plist"
read_plist() { /usr/libexec/PlistBuddy -c "Print :$1" "$plist"; }

[[ "$(read_plist CFBundleIdentifier)" == "$SENIOR_CLUB_IOS_BUNDLE_ID" ]]
[[ "$(read_plist GADApplicationIdentifier)" == "$EXPO_PUBLIC_ADMOB_IOS_APP_ID" ]]
[[ "$(read_plist GADDelayAppMeasurementInit)" == true ]]
[[ -n "$(read_plist SKAdNetworkItems:0:SKAdNetworkIdentifier)" ]]
[[ -s "$app/main.jsbundle" ]]
if read_plist NSUserTrackingUsageDescription >/dev/null 2>&1; then
  echo "error: This release's no-ATT configuration must not declare a tracking prompt" >&2
  exit 1
fi
echo "Senior Club archive identity, embedded bundle and ad privacy metadata verified."
