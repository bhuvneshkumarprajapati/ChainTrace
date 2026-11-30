#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$#" == 0 && "${NODE_ENV:-}" != production && -z "${RENDER:-}${RENDER_SERVICE_ID:-}${VERCEL:-}${VERCEL_ENV:-}" ]] || { echo "Only disposable local validation allowed"; exit 1; }
exec bash scripts/test-wallet-migration-integration.sh backup
