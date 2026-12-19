#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"

if ! command -v bun >/dev/null 2>&1; then
  echo "Bun is required. Install it from https://bun.sh, then run this script again." >&2
  exit 1
fi

if [[ ! -f src/assets/cobblemon/source/source-manifest.json ]]; then
  echo "Cobblemon assets are missing. Restore the imported assets before setup." >&2
  exit 1
fi

echo "Installing dependencies..."
bun install --frozen-lockfile

echo "Building the production app..."
bun run build

echo "Setup complete. Start the game with ./start.sh"
