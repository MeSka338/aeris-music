#!/bin/sh
# Always launch Tauri's live options server along with Xcode.
set -e
cd "$(dirname "$0")/.."
. ./scripts/xcode-env.sh
node ./scripts/ios-session.mjs "$PWD/src-tauri/gen/apple/.tauri/cli-options-server.json"
exec pnpm tauri ios "$@"
