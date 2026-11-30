# PR #12 controlled staging rehearsal
This is an isolated rehearsal foundation. No new production routes, worker startup, DB migration, feature flag changes, signing-key deletion or smart contract deployment. The existing PR #9/#10/#11 gates are unchanged. Legacy production behavior is unchanged.

## Automated rehearsal
Install locked backend and blockchain dependencies (npm ci in server and blockchain). Run bash scripts/run-staging-rehearsal.sh on a disposable Linux machine with Docker, Node 22 and free loopback ports 27027/18545/15080. It runs the existing disposable Mongo replica-set and Hardhat harness with a random staging DB name and sanitized child environment. Do not run alongside other fixtures. Only the created Docker container/process is cleaned up. No production data export.
The rehearsal checks synthetic legacy conflicts, dry-run counts, atomic registry abort, idempotent backfill, fixture registry restoration before chain activity, concurrent checkpoint commits, DB validation failure rollback, external ownership discrepancy, restart and reorg halt. The backfill runs only in a dedicated hardeningstaging fixture at block one with no product/intent/transaction records. No automatic wallet reassignment or repair. It is not a general production migration script.

## Real browser rehearsal (manual opt-in)
Use a disposable Linux desktop or VM with a reviewed official unpacked MetaMask extension and verified artifact digest, pinned Playwright and Chromium. No personal browser profile, seed phrase, private key or existing wallet. Run:
CHAINTRACE_DISPOSABLE_BROWSER=1 bash scripts/run-staging-rehearsal.sh --browser /absolute/reviewed-extension EXACT_VERSION /absolute/playwright/index.mjs
The harness starts its own disposable chain and API. Create a new wallet inside the fresh profile, select local RPC http://127.0.0.1:18545, chain 31337; the harness verifies genesis. Approve connection, reject a registration, approve the resumed registration, reload browser and restart API, then approve a transfer. The actual signedWallet.js module invokes the extension. The backend independently reconciles receipts and checks Mongo and chain ownership; ordinary legacy write routes are denied. This is a minimal browser signing + API integration, not full dashboard navigation. No production credential is loaded; use an isolated VM firewall as proxy settings are not a security sandbox. Browser interaction requires an operator and the reviewed extension; it is NOT a standard CI pass. Additional manual cases: switch account/network while approval pending, close before hash returns, replacement, insufficient gas, compare displayed calldata and recipient. Record sanitized result, version, fixture ID and test outcome; never log secrets.

## Independent read-only Sepolia finality
Separate from all fixture execution. An operator must verify two independently operated RPC services, their HTTPS endpoints and the intended historical contract/genesis/runtime-code hashes independently. Do not use production signing credentials. Supply through a temporary local environment, never commit URLs or secrets:
NODE_ENV=test
SEPOLIA_READONLY_REHEARSAL=true
SEPOLIA_PROVIDER_INDEPENDENCE_REVIEWED=true
SEPOLIA_READ_RPC_A and SEPOLIA_READ_RPC_B (distinct reviewed HTTPS hostnames)
SEPOLIA_REHEARSAL_CONTRACT, SEPOLIA_REHEARSAL_GENESIS, SEPOLIA_REHEARSAL_CODE_HASH (lowercase pinned hex)
Run node server/scripts/verify-sepolia-finality.js EXISTING_TX_HASH. Only eth_chainId, eth_getBlockByNumber, eth_getCode and eth_getTransactionReceipt are sent; no signer, broadcasts, redirects or database. Both endpoints must attest chain identity and finalized canonical receipt. Distinct hostnames alone do not prove independence; operator review is mandatory. A FINALIZED result attests receipt finality, not business authorization or contract-specific event membership. Use independently reviewed historical evidence. Missing data, disagreement or timeout fails closed. Mock transport checks run in CI; live independent verification is outstanding until approved endpoints/pins are supplied.

## Evidence gate
Record exact commit, CI run, fixture results, browser run and live RPC review separately. Actual browser and live RPC evidence must be collected before any production activation. Keep existing production execution disabled. See rollback-runbook.md.
