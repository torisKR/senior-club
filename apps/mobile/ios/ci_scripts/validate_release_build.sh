#!/bin/bash
set -euo pipefail

[[ "${CONFIGURATION:-}" == Release || "${ACTION:-}" == install ]] || exit 0
ios_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ ! -f "$ios_dir/.xcode.env.senior-club" ]]; then
  echo "error: Missing iOS release settings. Run ios/ci_scripts/prepare_release.cjs with the registered iOS IDs." >&2
  exit 1
fi
source "$ios_dir/.xcode.env.senior-club"
"$NODE_BINARY" - "$ios_dir/../scripts/ios-release-environment.cjs" <<'JS'
const config = require(process.argv[2]).validateIOSRelease(process.env);
if (process.env.PRODUCT_BUNDLE_IDENTIFIER !== config.bundleId ||
    process.env.SENIOR_CLUB_ADMOB_APP_ID !== config.appId) {
  throw new Error('Release Xcode settings do not match the configured iOS bundle/App ID');
}
JS
