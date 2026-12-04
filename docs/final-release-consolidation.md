# Final release-readiness consolidation — PR28

Scope: exact PR27 f461cc38c0d69a36edee5da1c0864429a1687e36, main 46027581eb48f8b4a1f2f0fa6b62a0c31895f3db. Draft-only. All 12 CI jobs retained. No new production capability or signing changes.

## Outstanding PR dependency audit (snapshot)
| PR | Head (short) | Base | Disposition for independent review |
|---|---|---|---|
| 2 | ceaab80 | main | Old public verification limiter; PR24 implements bounded admission/dedup. Compare behavior, do not blindly merge stale branch. |
| 18 | 899f101 | main | Port canonical transaction index, cutover browser, deployment provenance and raw bundle validation. |
| 19 | 43e2dfe | PR18 | Port offline diagnostic and regression tests. |
| 20 | 6a7b81f | PR19 | PR27 already ported recovery and cleanup; newer PR24 retains dependency patches. |
| 21 | 0e5c45f | main | Separate urgent security hotfix; old CI not fresh, missing later BusyBox patch. Refresh and independently review before considering isolated urgent release. |
| 22 | 46c4883 | main | Aggregate exact-candidate CI gate; included in consolidated ancestry. |
| 23 | 03e88b6 | PR22 | API operational safety; included. |
| 24 | 63bc6e8 | PR23 | Authorization, canonical signed-event receipt, public verification, newer OS patches; included. |
| 25 | fa4457c | PR24 | Cursor pagination and proposed fixture-only indexes; included. |
| 26 | fac9798 | PR25 | Bounded health and graceful drain; included. |
| 27 | f461cc3 | PR26 | Actual isolated recovery; included. |
| 28 | current | PR27 | Consolidated candidate; not a merge into main. |

Do not close or merge other branches automatically. Proposed shortest integration path: after independent review of full diff against current main and explicit owner instruction, retarget this consolidated branch to main (or create one reviewed integration PR with equivalent tree), remove temporary stack-base allowances as appropriate, and obtain fresh exact-main prospective merge CI and genuine approvals. Review the complete ancestry and overlap, not just PR28 incremental diff. If urgent PR21 security-only release is authorized first, refresh missing patches and integrate exact resulting main, rerun all checks, and obtain new approvals. Do not merge both overlapping stacks by default. Existing main ruleset has no bypass, one independent approval and eleven protected checks; aggregate twelfth check is not yet required in main ruleset. Before release, require aggregate green and separately authorize any rule update; do not change it in this PR. Do not assume prior approvals transfer. Older successful scans are historical snapshots; refresh npm audits and Docker scanner at actual release, including existing ws/OpenSSL/BusyBox fixes. No exceptions added; reviewed dev-only advisory exception must be reassessed before real-key tooling use.

## Functional/operational gap triage
- P0: legacy signer remains existing production behavior; DB/chain split writes and real-world rollback cannot be proven atomic. User-signed and cutover paths remain fixture-only; do not activate by flags. Independently reconcile ownership and pending intents, review secure production architecture and signer retirement, preserve keys. No production activation implementation in this PR.
- P1: public QR limiter/incident/metrics state is process-local; distributed quotas and retention, proxy trust, privacy minimization (public populated email and controller logs), audit transaction integrity, token revocation, external alerting and browser UX need scoped staging review. PR25 pagination bounds lists but searches/page stats are page-local, unknown clients need adaptation, existing schema autoIndex behavior unchanged; proposed indexes require explicit separate rollout approval and preflight, no DDL here. Unbounded product history and legacy multi-system writes remain risk. Do not claim all functional/security gaps closed.
- P1: actual MetaMask browser fixture is operator-assisted; reviewed extension/tooling, disposable environment and egress isolation required. No actual browser, live RPC, production inventory, provider metadata or deployment calls made in this work. Rehearsal checks are not real recovery certification. Existing independent reviewer trust absent until provisioned and verified.

## Shortest safe release sequence (owner and reviewers)
1. Freeze feature work. Independently review consolidated diff, all outstanding security/functional risks and exact upstream main. Choose single integration route or refreshed urgent hotfix first; separate explicit permission before retarget/merge/deploy.
2. Run all 12 checks on actual prospective main merge, no missing/failed/skipped jobs; dependency and image audit fresh. Require genuinely trusted independent human approval of exact final head and active main protections. No self-review.
3. Merge only as disabled foundation after separate authorization. Verify actual main push CI and exact Render LIVE / Vercel READY production alias for merged SHA. Read-only smoke after separate deployment authorization. No change to flags, contracts, signing keys, production records.
4. Parallel authorized evidence collection for exact merged SHA: actual disposable legacy and cutover MetaMask (reviewed tooling/network), two genuinely independent read-only Sepolia providers and canonical tx index, actual backup/rollback plus reviewed incident exercise, authorized minimal offline wallet inventory, independent deployment attestation, legacy signer plan, original main CI logs. Do not relabel stacked or synthetic evidence. CI report format below.
5. Use private operator-owned 0700 evidence directory outside clean checkout; preflight command below. Assemble all 9 raw/review/artifact triplets with existing tools, create unsigned manifest, obtain two distinct independently pinned Ed25519 reviewer signatures; check release readiness and three-role pilot-plan approval. Do not generate fake trust or use ephemeral unit test keys. Even valid local evidence and signed plans cannot enable execution.
6. Only after independent authorization, design/review actual production activation implementation, approved minimal cohort, explicit release identity, expiry, stop conditions, distributed concurrency, independent finality and verified emergency halt/recovery. No activation or signing-key removal until separately authorized and safe. Verify end-to-end real production with controlled read-only/authorized smoke. Production execution is still blocked; completion depends on human approvals and authorized evidence.

## Offline preflight
`NODE_ENV=test node server/scripts/preflight-final-readiness.js EXACT_CHECKOUT_SHA /private/evidence`
Always exits 1 and reports BLOCKED, even with 27 consistent files. It reads known files only, rejects dirty/wrong checkout, Git overrides, unsafe/symlink evidence paths, missing/stale/invalid observations and tampered artifacts. Matching local bytes are not a trusted review. Requires independently provisioned deployment reviewer pin for smoke evidence. Then existing manifest/release/pilot verification, separate approvals. No writes or live network.

CI raw report details require mode MAIN_PUSH, runId string, testedCommit and gateCandidate exact main SHA, jobCount 12, gateResult PASS, productionExecutionAuthorized false. Four mandatory checks eleven_checks, exact_commit, dependency_release_gate, aggregate_gate. Validate original GitHub run and logs independently; the shape validator cannot prove a caller's JSON came from GitHub. Older eight-gate manifests and stacked CI raw data are rejected.

Cutover browser: use reviewed disposable Linux environment and `bash scripts/run-staging-rehearsal.sh --browser-cutover REVIEWED_EXTENSION EXACT_VERSION REVIEWED_PLAYWRIGHT_ENTRY` only after independent review of required CHAINTRACE_* tooling and isolation pins (see runner). No real wallet seed. Outer cleanup checks group, labeled container, anonymous volume, ports, scratch before positive observation. Browser harness not executed in normal CI; syntax and non-browser fixture regressions only.

The remaining blockers are operational/human, not grounds for endlessly opening feature PRs. Do not mark incident_runbook PASS without actual reviewed exercise. No release date promise.
