#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "${NODE_ENV:-}" != production && -z "${RENDER:-}${RENDER_SERVICE_ID:-}${VERCEL:-}${VERCEL_ENV:-}" ]] || { echo "Hosted/production rehearsal refused"; exit 1; }
if [[ "${1:-}" == "--browser" || "${1:-}" == "--browser-cutover" ]]; then
  mode="${1#--}"
  shift
  [[ "$#" == 3 && "${CHAINTRACE_DISPOSABLE_BROWSER:-}" == 1 && "${CHAINTRACE_BROWSER_ISOLATION_REVIEWED:-}" == 1 ]] || { echo "Supply reviewed extension path, exact version, Playwright entry"; exit 2; }
  exec bash scripts/test-wallet-migration-integration.sh "$mode" "$@"
fi
[[ "$#" == 0 ]]
exec bash scripts/test-wallet-migration-integration.sh staging
