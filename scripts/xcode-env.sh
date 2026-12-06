#!/bin/sh
# Xcode launched from Finder does not inherit the terminal's PATH.
export PATH="$HOME/.cargo/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

if [ -s "$HOME/.nvm/nvm.sh" ]; then
  export NVM_DIR="$HOME/.nvm"
  . "$NVM_DIR/nvm.sh" --no-use
  nvm use 24 >/dev/null || exit 1
fi

command -v node >/dev/null || { echo "error: Node.js is missing from Xcode's PATH" >&2; exit 1; }
command -v pnpm >/dev/null || { echo "error: pnpm is missing from Xcode's PATH" >&2; exit 1; }
