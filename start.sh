#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"

if ! command -v bun >/dev/null 2>&1; then
  echo "Bun is required. Install it from https://bun.sh, then run this script again." >&2
  exit 1
fi

if [[ ! -x node_modules/.bin/tsx || ! -f dist/index.html ]]; then
  echo "The app is not set up yet. Run ./setup.sh first." >&2
  exit 1
fi

echo "Starting Poke Voxel at http://localhost:${PORT:-3000}"
exec bun run start
