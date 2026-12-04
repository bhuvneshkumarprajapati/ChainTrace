#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Never accept caller-supplied database/RPC endpoints or deployment credentials.
[[ "${NODE_ENV:-}" != production && -z "${RENDER:-}${RENDER_SERVICE_ID:-}${VERCEL:-}${VERCEL_ENV:-}" ]] || { echo "Hosted/production fixture refused"; exit 1; }
git diff --quiet && git diff --cached --quiet && [[ -z "$(git ls-files --others --exclude-standard)" ]] || { echo "Use an unchanged clean checkout"; exit 1; }
fixture_commit="$(git rev-parse HEAD)"
[[ "$fixture_commit" =~ ^[a-f0-9]{40}$ ]]
if [[ -n "${CHAINTRACE_EXPECTED_CHECKOUT:-}" ]]; then
  [[ "$fixture_commit" == "$CHAINTRACE_EXPECTED_CHECKOUT" ]] || { echo "Evidence checkout mismatch"; exit 1; }
fi
if [[ "${1:-}" == browser || "${1:-}" == browser-cutover ]]; then
  [[ "$#" == 4 && "${CHAINTRACE_DISPOSABLE_BROWSER:-}" == 1 && "${CHAINTRACE_BROWSER_ISOLATION_REVIEWED:-}" == 1 && "${CHAINTRACE_EXTENSION_TREE_SHA256:-}" =~ ^[a-f0-9]{64}$ ]] || { echo "Browser preflight refused"; exit 1; }
fi
if [[ "${1:-}" == browser-cutover ]]; then
  [[ "$fixture_commit" == "${CHAINTRACE_EXPECTED_CHECKOUT:-}" && "${CHAINTRACE_PLAYWRIGHT_TREE_SHA256:-}" =~ ^[a-f0-9]{64}$ && "${CHAINTRACE_CHROMIUM_SHA256:-}" =~ ^[a-f0-9]{64}$ && "${CHAINTRACE_ISOLATION_EVIDENCE_SHA256:-}" =~ ^[a-f0-9]{64}$ && -d "${CHAINTRACE_PLAYWRIGHT_ROOT:-}" && -d "${CHAINTRACE_CHROMIUM_ROOT:-}" && -x "${CHAINTRACE_CHROMIUM_EXECUTABLE:-}" && -f "${CHAINTRACE_ISOLATION_EVIDENCE_FILE:-}" ]] || { echo "Reviewed browser tooling and isolation evidence required"; exit 1; }
fi
for file in .env server/.env blockchain/.env; do
  [[ ! -e "$file" && ! -L "$file" ]] || { echo "Use a clean disposable checkout without environment files"; exit 1; }
done
[[ -z "${DOCKER_HOST:-}${DOCKER_CONTEXT:-}" && "$(docker context show)" == default ]] || { echo "Local default Docker context required"; exit 1; }
env -i PATH="$PATH" HOME="$HOME" node -e 'const net=require("node:net");(async()=>{for(const port of [27027,27028,18545,18546,15080,15081])await new Promise((ok,fail)=>{const s=net.createServer();s.once("error",fail);s.listen(port,"127.0.0.1",()=>s.close(ok));});})().catch(()=>{console.error("Fixture port occupied");process.exitCode=1;})'

mongo="chaintrace-migration-ci-$$"
tmp="$(mktemp -d)"
hardhat_pid=""
mongo_id=""
restore_id=""
fixture_nonce="$(env -i PATH="$PATH" HOME="$HOME" node -e 'process.stdout.write(require("node:crypto").randomBytes(24).toString("hex"))')"
cleanup() {
  if [[ -n "$hardhat_pid" ]]; then kill -- "-$hardhat_pid" 2>/dev/null || true; fi
  if [[ -n "$mongo_id" ]]; then docker rm -f -v "$mongo_id" >/dev/null 2>&1 || true; fi
  if [[ -n "$restore_id" ]]; then docker rm -f -v "$restore_id" >/dev/null 2>&1 || true; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
mongo_id="$(docker run -d --label "org.chaintrace.fixture=$fixture_nonce" --name "$mongo" -p 127.0.0.1:27027:27017 mongo:7.0 --replSet rs0 --bind_ip_all)"
for i in $(seq 1 60); do
  if docker exec "$mongo_id" mongosh --quiet --eval 'db.adminCommand({ping:1}).ok' 2>/dev/null | grep -qx 1; then break; fi
  sleep 1
done
docker exec "$mongo_id" mongosh --quiet --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27017"}]})'
ready=0
for i in $(seq 1 60); do
  if docker exec "$mongo_id" mongosh --quiet --eval 'db.hello().isWritablePrimary' 2>/dev/null | grep -qx true; then ready=1; break; fi
  sleep 1
done
[[ "$ready" = 1 ]]
(cd blockchain && env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test npx --no-install hardhat build)
# Directly exec the locked Hardhat CLI for the backup fixture, avoiding an npm
# wrapper and orphaned grandchildren when checking process-group cleanup.
if [[ "${1:-}" == backup || "${1:-}" == browser-cutover ]]; then
  setsid env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test bash -c 'cd blockchain && exec node node_modules/hardhat/dist/src/cli.js node --hostname 127.0.0.1 --port 18545' >"$tmp/hardhat.log" 2>&1 &
else
  setsid env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test bash -c 'cd blockchain && exec npx --no-install hardhat node --hostname 127.0.0.1 --port 18545' >"$tmp/hardhat.log" 2>&1 &
fi
hardhat_pid=$!
ready=0
for i in $(seq 1 60); do
  if ! kill -0 "$hardhat_pid" 2>/dev/null; then echo "Hardhat fixture exited"; exit 1; fi
  if curl --noproxy "*" --silent --fail --max-time 2 -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' http://127.0.0.1:18545/ | grep -q '"0x7a69"'; then ready=1; break; fi
  if ! kill -0 "$hardhat_pid" 2>/dev/null; then echo "Hardhat fixture exited"; exit 1; fi
  sleep 1
done
[[ "$ready" = 1 ]]
# Separate restore replica set/container, created only for backup rehearsal.
if [[ "${1:-}" == backup ]]; then
  restore_id="$(docker run -d --label "org.chaintrace.fixture=$fixture_nonce" --name "$mongo-restore" -p 127.0.0.1:27028:27017 mongo:7.0 --replSet rs0 --bind_ip_all)"
  ready=0
  for i in $(seq 1 60); do
    if docker exec "$restore_id" mongosh --quiet --eval 'db.adminCommand({ping:1}).ok' 2>/dev/null | grep -qx 1; then ready=1; break; fi
    sleep 1
  done
  [[ "$ready" = 1 ]]
  docker exec "$restore_id" mongosh --quiet --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27017"}]})'
  ready=0
  for i in $(seq 1 60); do
    if docker exec "$restore_id" mongosh --quiet --eval 'db.hello().isWritablePrimary' 2>/dev/null | grep -qx true; then ready=1; break; fi
    sleep 1
  done
  [[ "$ready" = 1 ]]
fi
[[ "$(git rev-parse HEAD)" == "$fixture_commit" ]] && git diff --quiet && git diff --cached --quiet || { echo "Fixture checkout changed"; exit 1; }
# Pass only a minimal environment; no production credentials enter the harness.
case "${1:-migration}" in
  migration) test_file=walletMigration.integration.test.js ;;
  signed) test_file=signedOperation.integration.test.js ;;
  pilot|cutover|browser-cutover) test_file=pilotExecution.integration.test.js ;;
  hardening) test_file=securityHardening.integration.test.js ;;
  staging) test_file=stagingRehearsal.integration.test.js ;;
  backup) test_file=backupRestore.integration.test.js ;;
  browser) test_file=metamaskStaging.integration.test.js ;;
  *) echo "Unknown fixture"; exit 2 ;;
esac
if [[ "${1:-}" == browser ]]; then
  [[ "$#" == 4 && "${CHAINTRACE_DISPOSABLE_BROWSER:-}" == 1 && "${CHAINTRACE_BROWSER_ISOLATION_REVIEWED:-}" == 1 ]]
  env -i PATH="$PATH" HOME="$HOME" DISPLAY="${DISPLAY:-}" XAUTHORITY="${XAUTHORITY:-}" NODE_ENV=test CHAINTRACE_DISPOSABLE_FIXTURE=1 CHAINTRACE_DISPOSABLE_BROWSER=1 CHAINTRACE_BROWSER_ISOLATION_REVIEWED=1 CHAINTRACE_EXTENSION_TREE_SHA256="${CHAINTRACE_EXTENSION_TREE_SHA256:-}" CHAINTRACE_EVIDENCE_COMMIT="$fixture_commit" CHAINTRACE_BROWSER_CONTAINER="$mongo_id" CHAINTRACE_BACKUP_NONCE="$fixture_nonce" node "server/tests/$test_file" "$2" "$3" "$4"
elif [[ "${1:-}" == browser-cutover ]]; then
  rc=0
  env -i CHAINTRACE_PLAYWRIGHT_ROOT="$CHAINTRACE_PLAYWRIGHT_ROOT" CHAINTRACE_PLAYWRIGHT_TREE_SHA256="$CHAINTRACE_PLAYWRIGHT_TREE_SHA256" CHAINTRACE_CHROMIUM_ROOT="$CHAINTRACE_CHROMIUM_ROOT" CHAINTRACE_CHROMIUM_EXECUTABLE="$CHAINTRACE_CHROMIUM_EXECUTABLE" CHAINTRACE_CHROMIUM_SHA256="$CHAINTRACE_CHROMIUM_SHA256" CHAINTRACE_ISOLATION_EVIDENCE_FILE="$CHAINTRACE_ISOLATION_EVIDENCE_FILE" CHAINTRACE_ISOLATION_EVIDENCE_SHA256="$CHAINTRACE_ISOLATION_EVIDENCE_SHA256" CHAINTRACE_BROWSER_REPORT="$tmp/cutover.raw.json" PATH="$PATH" HOME="$HOME" DISPLAY="${DISPLAY:-}" XAUTHORITY="${XAUTHORITY:-}" NODE_ENV=test CHAINTRACE_DISPOSABLE_FIXTURE=1 CHAINTRACE_CUTOVER_FIXTURE=1 CHAINTRACE_DISPOSABLE_BROWSER=1 CHAINTRACE_BROWSER_ISOLATION_REVIEWED=1 CHAINTRACE_EXTENSION_TREE_SHA256="${CHAINTRACE_EXTENSION_TREE_SHA256:-}" CHAINTRACE_PILOT_CONTAINER="$mongo_id" CHAINTRACE_BACKUP_NONCE="$fixture_nonce" CHAINTRACE_EVIDENCE_COMMIT="$fixture_commit" node "server/tests/$test_file" "$2" "$3" "$4" || rc=$?
  report=""
  if [[ "$rc" == 0 && -s "$tmp/cutover.raw.json" ]]; then report="$(cat "$tmp/cutover.raw.json")"; else rc=1; fi
  volumes="$(docker inspect --format '{{range .Mounts}}{{println .Name}}{{end}}' "$mongo_id")" || rc=1
  [[ -n "$volumes" ]] || rc=1
  kill -- "-$hardhat_pid" 2>/dev/null || { echo "BROWSER_CLEANUP_HARDHAT_SIGNAL_FAILED"; rc=1; }
  wait "$hardhat_pid" 2>/dev/null || true
  # A zombie is already terminated and owns no listening sockets. Inspect process
  # state, not kill -0 alone (which also returns success for a zombie).
  group_clean=0
  for attempt in $(seq 1 10); do
    if processes="$(ps -eo pgid=,stat=)" && live_count="$(awk -v pg="$hardhat_pid" '$1==pg && $2 !~ /^Z/ {count++} END{print count+0}' <<<"$processes")" && [[ "$live_count" == 0 ]]; then
      group_clean=1; break
    fi
    sleep 1
  done
  if [[ "$group_clean" == 1 ]]; then hardhat_pid=""; echo "BROWSER_CLEANUP_HARDHAT_STOPPED"; else echo "BROWSER_CLEANUP_HARDHAT_GROUP_REMAINS"; rc=1; fi
  docker rm -f -v "$mongo_id" >/dev/null || { echo "BROWSER_CLEANUP_CONTAINER_REMOVE_FAILED"; rc=1; }
  remaining="$(docker ps -aq --no-trunc --filter "label=org.chaintrace.fixture=$fixture_nonce")" || { echo "BROWSER_CLEANUP_CONTAINER_QUERY_FAILED"; rc=1; }
  [[ -z "$remaining" ]] || { echo "BROWSER_CLEANUP_CONTAINER_REMAINS"; rc=1; }
  existing_volumes="$(docker volume ls -q)" || { echo "BROWSER_CLEANUP_VOLUME_QUERY_FAILED"; rc=1; }
  for volume in $volumes; do
    [[ "$volume" =~ ^[a-f0-9]{64}$ ]] || { echo "BROWSER_CLEANUP_UNEXPECTED_VOLUME"; rc=1; }
    if grep -Fxq "$volume" <<<"$existing_volumes"; then echo "BROWSER_CLEANUP_VOLUME_REMAINS"; rc=1; fi
  done
  ports_clean=0
  for attempt in $(seq 1 10); do
    if env -i PATH="$PATH" HOME="$HOME" node -e 'const net=require("node:net");(async()=>{for(const port of [27027,27028,18545,18546,15080,15081])await new Promise((ok,fail)=>{const s=net.createServer();s.once("error",()=>fail(Error("Fixture port still bound: "+port)));s.listen(port,"127.0.0.1",()=>s.close(ok));});})().catch(e=>{console.error(e.message);process.exitCode=1})'; then ports_clean=1; break; fi
    sleep 1
  done
  if [[ "$ports_clean" == 1 ]]; then echo "BROWSER_CLEANUP_PORTS_RELEASED"; else echo "BROWSER_CLEANUP_PORTS_FAILED"; rc=1; fi
  rm -rf "$tmp" || rc=1
  if [[ "$rc" == 0 && ! -e "$tmp" && -n "$report" ]]; then trap - EXIT; printf 'CUTOVER_BROWSER_OBSERVATION %s\n' "$report"; else printf 'CUTOVER_BROWSER_FAILURE commit=%s cleanup_or_execution_failed\n' "$fixture_commit"; exit 1; fi
elif [[ "${1:-}" == pilot || "${1:-}" == cutover ]]; then
  cutover=0; [[ "${1:-}" != cutover ]] || cutover=1
  env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test CHAINTRACE_DISPOSABLE_FIXTURE=1 CHAINTRACE_CUTOVER_FIXTURE="$cutover" CHAINTRACE_PILOT_CONTAINER="$mongo_id" CHAINTRACE_BACKUP_NONCE="$fixture_nonce" CHAINTRACE_EVIDENCE_COMMIT="$fixture_commit" node "server/tests/$test_file"
elif [[ "${1:-}" == backup ]]; then
  rc=0
  # Record only the anonymous fixture volumes, never touch unrelated containers or volumes.
  volumes="$(docker inspect --format '{{range .Mounts}}{{println .Name}}{{end}}' "$mongo_id" "$restore_id")"
  [[ -n "$volumes" ]]
  env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test CHAINTRACE_DISPOSABLE_FIXTURE=1 CHAINTRACE_BACKUP_CONTAINER="$mongo_id" CHAINTRACE_BACKUP_NONCE="$fixture_nonce" CHAINTRACE_RESTORE_CONTAINER="$restore_id" CHAINTRACE_EVIDENCE_COMMIT="$fixture_commit" CHAINTRACE_BACKUP_REPORT="$tmp/backup.raw.json" CHAINTRACE_ROLLBACK_REPORT="$tmp/rollback.raw.json" node "server/tests/$test_file" || rc=1
  if [[ "$rc" == 0 ]]; then
  env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test CHAINTRACE_DISPOSABLE_FIXTURE=1 CHAINTRACE_PERF_CONTAINER="$mongo_id" CHAINTRACE_PERF_NONCE="$fixture_nonce" CHAINTRACE_EVIDENCE_COMMIT="$fixture_commit" node server/tests/queryPerformance.integration.test.js || rc=1
  fi
  if [[ "$rc" == 0 ]]; then
  env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test CHAINTRACE_DISPOSABLE_FIXTURE=1 CHAINTRACE_RELIABILITY_CONTAINER="$mongo_id" CHAINTRACE_RELIABILITY_NONCE="$fixture_nonce" CHAINTRACE_EVIDENCE_COMMIT="$fixture_commit" node server/tests/operationalReliability.integration.test.js || rc=1
  fi
  # All positive raw observations are withheld until both containers, volumes,
  # the Hardhat process group, API/RPC sockets and private scratch are gone.
  if [[ "$rc" != 0 ]]; then echo "ROLLBACK_FIXTURE_TESTS_FAILED"; else echo "ROLLBACK_FIXTURE_TESTS_COMPLETED"; fi
  kill -- "-$hardhat_pid" 2>/dev/null || { echo "ROLLBACK_CLEANUP_HARDHAT_SIGNAL_FAILED"; rc=1; }
  wait "$hardhat_pid" 2>/dev/null || true
  # A zombie is already terminated and owns no listening sockets. Inspect process
  # state, not kill -0 alone (which also returns success for a zombie).
  group_clean=0
  for attempt in $(seq 1 10); do
    if processes="$(ps -eo pgid=,stat=)" && live_count="$(awk -v pg="$hardhat_pid" '$1==pg && $2 !~ /^Z/ {count++} END{print count+0}' <<<"$processes")" && [[ "$live_count" == 0 ]]; then
      group_clean=1; break
    fi
    sleep 1
  done
  if [[ "$group_clean" == 1 ]]; then hardhat_pid=""; echo "ROLLBACK_CLEANUP_HARDHAT_STOPPED"; else echo "ROLLBACK_CLEANUP_HARDHAT_GROUP_REMAINS"; rc=1; fi
  docker rm -f -v "$mongo_id" "$restore_id" >/dev/null || { echo "ROLLBACK_CLEANUP_CONTAINER_REMOVE_FAILED"; rc=1; }
  remaining="$(docker ps -aq --no-trunc --filter "label=org.chaintrace.fixture=$fixture_nonce")" || { echo "ROLLBACK_CLEANUP_CONTAINER_QUERY_FAILED"; rc=1; }
  [[ -z "$remaining" ]] || { echo "ROLLBACK_CLEANUP_CONTAINER_REMAINS"; rc=1; }
  existing_volumes="$(docker volume ls -q)" || { echo "ROLLBACK_CLEANUP_VOLUME_QUERY_FAILED"; rc=1; }
  for volume in $volumes; do
    [[ "$volume" =~ ^[a-f0-9]{64}$ ]] || { echo "ROLLBACK_CLEANUP_UNEXPECTED_VOLUME"; rc=1; }
    if grep -Fxq "$volume" <<<"$existing_volumes"; then echo "ROLLBACK_CLEANUP_VOLUME_REMAINS"; rc=1; fi
  done
  ports_clean=0
  for attempt in $(seq 1 10); do
    if env -i PATH="$PATH" HOME="$HOME" node -e 'const net=require("node:net");(async()=>{for(const port of [27027,27028,18545,18546,15080,15081])await new Promise((ok,fail)=>{const s=net.createServer();s.once("error",()=>fail(Error("Fixture port still bound: "+port)));s.listen(port,"127.0.0.1",()=>s.close(ok));});})().catch(e=>{console.error(e.message);process.exitCode=1})'; then ports_clean=1; break; fi
    sleep 1
  done
  if [[ "$ports_clean" == 1 ]]; then echo "ROLLBACK_CLEANUP_PORTS_RELEASED"; else echo "ROLLBACK_CLEANUP_PORTS_FAILED"; rc=1; fi
  reports=""
  if [[ "$rc" == 0 ]]; then
    reports="$(env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test node server/scripts/finalize-rollback-fixture.js "$fixture_commit" "$tmp/backup.raw.json" "$tmp/rollback.raw.json")" || rc=1
  fi
  rm -rf "$tmp" || { echo "ROLLBACK_CLEANUP_SCRATCH_FAILED"; rc=1; }
  if [[ "$rc" == 0 && ! -e "$tmp" && -n "$reports" ]]; then
    echo "ROLLBACK_CLEANUP_VERIFIED"
    trap - EXIT
    printf '%s\n' "$reports"
  else
    echo "ROLLBACK_FIXTURE_FAILURE commit=$fixture_commit execution_or_cleanup_failed"
    exit 1
  fi
else
  env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test CHAINTRACE_DISPOSABLE_FIXTURE=1 node "server/tests/$test_file"
fi
