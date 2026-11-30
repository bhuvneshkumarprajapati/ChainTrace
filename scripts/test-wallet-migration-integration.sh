#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Never accept caller-supplied database/RPC endpoints or deployment credentials.
mongo="chaintrace-migration-ci-$$"
tmp="$(mktemp -d)"
hardhat_pid=""
mongo_id=""
cleanup() {
  if [[ -n "$hardhat_pid" ]]; then kill -- "-$hardhat_pid" 2>/dev/null || true; fi
  if [[ -n "$mongo_id" ]]; then docker rm -f "$mongo_id" >/dev/null 2>&1 || true; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
mongo_id="$(docker run -d --name "$mongo" -p 127.0.0.1:27027:27017 mongo:7.0 --replSet rs0 --bind_ip_all)"
for i in $(seq 1 60); do
  if docker exec "$mongo" mongosh --quiet --eval 'db.adminCommand({ping:1}).ok' 2>/dev/null | grep -qx 1; then break; fi
  sleep 1
done
docker exec "$mongo" mongosh --quiet --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27017"}]})'
ready=0
for i in $(seq 1 60); do
  if docker exec "$mongo" mongosh --quiet --eval 'db.hello().isWritablePrimary' 2>/dev/null | grep -qx true; then ready=1; break; fi
  sleep 1
done
[[ "$ready" = 1 ]]
(cd blockchain && npx --no-install hardhat build)
setsid bash -c 'cd blockchain && exec npx --no-install hardhat node --hostname 127.0.0.1 --port 18545' >"$tmp/hardhat.log" 2>&1 &
hardhat_pid=$!
ready=0
for i in $(seq 1 60); do
  if curl --silent --fail --max-time 2 -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' http://127.0.0.1:18545/ | grep -q '"0x7a69"'; then ready=1; break; fi
  if ! kill -0 "$hardhat_pid" 2>/dev/null; then echo "Hardhat fixture exited"; exit 1; fi
  sleep 1
done
[[ "$ready" = 1 ]]
# Pass only a minimal environment; no production credentials enter the harness.
case "${1:-migration}" in
  migration) test_file=walletMigration.integration.test.js ;;
  signed) test_file=signedOperation.integration.test.js ;;
  hardening) test_file=securityHardening.integration.test.js ;;
  staging) test_file=stagingRehearsal.integration.test.js ;;
  browser) test_file=metamaskStaging.integration.test.js ;;
  *) echo "Unknown fixture"; exit 2 ;;
esac
if [[ "${1:-}" == browser ]]; then
  [[ "$#" == 4 && "${CHAINTRACE_DISPOSABLE_BROWSER:-}" == 1 ]]
  env -i PATH="$PATH" HOME="$HOME" DISPLAY="${DISPLAY:-}" XAUTHORITY="${XAUTHORITY:-}" NODE_ENV=test CHAINTRACE_DISPOSABLE_FIXTURE=1 CHAINTRACE_DISPOSABLE_BROWSER=1 node "server/tests/$test_file" "$2" "$3" "$4"
else
  env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test CHAINTRACE_DISPOSABLE_FIXTURE=1 node "server/tests/$test_file"
fi
