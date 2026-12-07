#!/bin/sh
set -eu
. "$PROJECT_DIR/../../../scripts/xcode-env.sh"
exec node "$PROJECT_DIR/../../../scripts/xcode-build.mjs" "$@"
