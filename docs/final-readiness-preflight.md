# PR #19 — final readiness preflight (disabled foundation)
This is a stacked preparation branch based on the exact PR #18 head 899f101e45905a960b228af5b15deaaad5737413. Do not merge ahead of PR #18 independent review, merge, and exact main deployment verification. Retarget/re-review after that dependency lands. No runtime flags, contract deployments, production exports, database changes, or signing-key retirement are authorized.

## Offline diagnostic
On a reviewed clean Linux checkout, use an operator-owned 0700 directory outside the repository. Retain evidence privately; never commit raw records, tokens, seed phrases, keys, or inventories. Run:
```sh
NODE_ENV=test node server/scripts/preflight-final-readiness.js EXACT_CHECKOUT_SHA /private/evidence
```
The command reads only the nine known raw/review/artifact triplets, reconstructs using the existing assembly rules, and reports sanitized states. The pinned deployment reviewer public-key fingerprint must be independently provisioned for smoke assembly. It never signs, writes evidence, contacts providers, or authorizes execution. Exit 1 is deliberate even when every local artifact matches: local consistency is not trust. An invalid observation cannot be repaired by guessing or modifying its original bytes. Recollect expired or mixed-commit observations. The clean checkout check does not prove deployed identity. Run the existing signed manifest and pilot validators separately with independently established trust pins.

## Final security-review regression coverage
The CLI refuses inherited GIT_* overrides and symlinked evidence directory paths, disables Git optional locks and fsmonitor for checkout checks, and retains the existing no-follow evidence-file reader. Use a canonical path in a private, operator-controlled directory; do not allow concurrent untrusted modification of the checkout or evidence directory. The test suite uses a temporary local Git repository, synthetic evidence and ephemeral test-only reviewer keys. It exercises a clean and dirty checkout, wrong commit, unsafe directory permissions, in-checkout directory, symlink directory/file, hosted and enabled-execution environments, and the complete nine-artifact bundle, including all 27 missing-file cases and each tampered assembled artifact. Even a matching full bundle exits 1 and remains BLOCKED. No actual evidence or approvals are created by these tests.

## Operational collection sequence (not executed by this PR)
| Evidence | Required next action |
| --- | --- |
| ci | Verify all eleven exact-head jobs and dependency release gate; repeat on merged main. |
| browser | Actual disposable MetaMask legacy registration, transfer, rejection, network/account changes and replacement, reviewed extension and isolation. |
| cutoverBrowser | Actual disposable authorized registry registration, restart recovery, wallet halt, denial and cleanup, with pinned tooling and independent isolation review. |
| sepolia | Two genuinely independent reviewed read-only providers, exact historical transaction, canonical finality, code and event provenance. No transaction sending. |
| wallet | Separately authorized offline minimal inventory, approved digest, fresh proof, zero conflicts and pending operations; no production export here. |
| backup | Actual disposable restore into separate Mongo instance; compare checksums, documents and indexes. |
| rollback | Actual disposable stale-ownership, reservation, loopback RPC outage, canonical reorg, durable halt across a fresh process and verified cleanup; independently reviewed incident runbook. |
| smoke | Exact deployed main SHA bracketed with authenticated read-only Render/Vercel metadata and pinned independent deployment reviewer attestation; public GET only. |
| legacy | Independently reviewed signer exclusion and ownership reconciliation plan; preserve keys. |

Follow docs/operational-evidence-runbook.md and docs/post-merge-evidence-recheck.md for existing collectors and prerequisites. Keep the nine existing gates and signed review validators unchanged. Actual evidence remains NOT RUN or unverified until obtained; unit tests and fixture outcomes are never operational certification. Existing CI checks also run for this stacked PR base; the pinned production smoke step intentionally skips when its base SHA is different. No production activation or automatic merge.
