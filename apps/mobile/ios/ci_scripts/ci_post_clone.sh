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

# RN 0.88 removed RCTImageView. LevelPlay 9.5.0 imports it but only uses UIKit.
header=apps/mobile/node_modules/unity-levelplay-mediation/ios/LevelPlayNativeAdView.h
echo "0e0d276b9662fdadb4b5524545679c3a715dd981b8b41bae3dc6e4a857244348  $header" | shasum -a 256 -c -
sed -i '' '/^#import <React\/RCTImageView\.h>$/d' "$header"

# RN 0.88.1 has already downloaded and checksum-verified both archives.
# Use its local source path so CocoaPods does not fetch the debug archive again.
rncore=apps/mobile/node_modules/react-native/scripts/cocoapods/rncore.rb
ruby - "$rncore" <<'RUBY'
file = ARGV.fetch(0)
source = File.read(file)
remote = 'return {:http => stable_tarball_url(@@react_native_version, :debug) } unless @@download_dsyms'
local = 'return {:http => ReactNativePodsUtils.local_file_uri(destinationDebug) }'
abort 'Unexpected React Native core resolver' unless source.split(remote, -1).size == 2 && source.include?(remote + "\n        " + local)
File.write(file, source.sub(remote, ''))
RUBY

cd "$ios_dir"
# Xcode Cloud can upgrade its preinstalled CocoaPods independently of the
# lockfile. Even unchanged pods can then have different spec checksums.
pods_version="$(awk '/^COCOAPODS: / {print $2}' Podfile.lock)"
if [[ ! "$pods_version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo 'error: Podfile.lock must declare one exact CocoaPods version.' >&2
  exit 1
fi
pod_cmd="$(command -v pod || true)"
if [[ -z "$pod_cmd" || "$("$pod_cmd" --version)" != "$pods_version" ]]; then
  if ! ruby -rrubygems -e 'exit(Gem::Version.new(RUBY_VERSION) >= Gem::Version.new("3.2"))'; then
    export HOMEBREW_NO_AUTO_UPDATE=1
    if ! brew list --versions ruby >/dev/null; then brew install ruby; fi
    export PATH="$(brew --prefix ruby)/bin:$PATH"
  fi
  pods_gems="$(mktemp -d "${TMPDIR:-/tmp}/seniorclub-pods.XXXXXX")"
  trap 'rm -rf -- "$pods_gems"' EXIT
  export GEM_HOME="$pods_gems"
  export GEM_PATH="$pods_gems"
  gem install --no-document --clear-sources --source https://rubygems.org --version "$pods_version" cocoapods
  pod_cmd="$pods_gems/bin/pod"
fi
test "$("$pod_cmd" --version)" = "$pods_version"
# CocoaPods hashes the resolved podspec source URI. Pin the local archive
# variant for this cloud checkout only. All other lock entries stay unchanged.
old_spec=dbd0bf94bbe1a1714bd4e27bc4f1bf33c02bb7b3
local_spec=dceead89b1b91706819ae1c276b9665635d2e056
grep -Fxq "  React-Core-prebuilt: $old_spec" Podfile.lock
sed -i '' "s/^  React-Core-prebuilt: $old_spec\$/  React-Core-prebuilt: $local_spec/" Podfile.lock
"$pod_cmd" install --deployment

# CocoaPods may write .xcode.env.local with an ephemeral node path.
printf 'export NODE_BINARY=%q\n' "$(command -v node)" > .xcode.env.local
