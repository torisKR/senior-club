#!/bin/bash
set -euo pipefail

ios_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
repo_dir="$(cd -- "$ios_dir/../../.." && pwd)"

# The workspace requires Node 24 or 26. Xcode Cloud's preinstalled Node varies.
if ! command -v node >/dev/null || ! node -e 'process.exit([24, 26].includes(+process.versions.node.split(".")[0]) ? 0 : 1)'; then
  export HOMEBREW_NO_AUTO_UPDATE=1
  if ! brew list --versions node@24 >/dev/null; then brew install node@24; fi
  export PATH="$(brew --prefix node@24)/bin:$PATH"
fi

# Validate before fetching dependencies. No production defaults or secrets are committed.
node "$ios_dir/ci_scripts/prepare_release.cjs"
cd "$repo_dir"
npm exec --yes --package=pnpm@9.14.2 -- pnpm install --frozen-lockfile

cd "$ios_dir"
if ! command -v pod >/dev/null; then HOMEBREW_NO_AUTO_UPDATE=1 brew install cocoapods; fi
if [[ -f Podfile.lock ]]; then
  pod install --deployment
else
  echo "warning: The initial iOS Podfile.lock has not been checked in yet."
  pod install
fi

# CocoaPods may write .xcode.env.local with an ephemeral node path.
printf 'export NODE_BINARY=%q\n' "$(command -v node)" > .xcode.env.local
