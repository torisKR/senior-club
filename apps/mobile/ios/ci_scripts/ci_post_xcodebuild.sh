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
[[ -n "$(read_plist SKAdNetworkItems:0:SKAdNetworkIdentifier)" ]]
[[ -s "$app/main.jsbundle" ]]
[[ "$(read_plist TorisLevelPlayAppKey)" == "${LEVELPLAY_APP_KEY:?}" ]]
[[ "$(read_plist TorisLevelPlayBannerId)" == "${LEVELPLAY_BANNER_ID:?}" ]]
if read_plist GADApplicationIdentifier >/dev/null 2>&1 || grep -aqE 'ca-app-pub-|react-native-google-mobile-ads' "$app/main.jsbundle"; then exit 1; fi
[[ -n "$(read_plist NSUserTrackingUsageDescription)" ]]
echo "Senior Club archive identity, embedded bundle and ad privacy metadata verified."
