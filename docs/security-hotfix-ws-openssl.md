# Security-only hotfix (draft)

Base: 46027581eb48f8b4a1f2f0fa6b62a0c31895f3db. Verified remediation source: PR #20 at 6a7b81f2478afe4cd06a1c589c742f437f950aa8. Only dependency overrides, the corresponding ws lock entries, the shared patched backend image base, and provenance/runtime verification steps are ported. Main's existing tests, approval requirements, smoke conditions, disabled execution gates and scan settings remain unchanged. No PR #18–20 feature code is included.

- GHSA-37g9-w4hg-h9qr: ws 8.23.1, official npm registry archive SHA-512 and source tag 321d47c8ff234a400b55ec606b8aed589328e24b checked in CI. Ethers v6 and Hardhat unchanged.
- CVE-2026-124709: signed Alpine repository upgrades of libcrypto3 and libssl3 to at least 3.5.9-r2; actual installed version checked from APK database inside a network-disabled disposable container.
- Existing all/runtime npm audits and HIGH/CRITICAL Trivy scan (existing ignore-unfixed policy) must pass. Registry identity/integrity is not a signed build attestation. Mutable base image and Alpine repositories require fresh checks for any later release.

No merge or deployment is authorized. Independent trusted review, exact-head CI and explicit authorization remain required. If this hotfix lands later, PR #18–20 must be reconciled against the new base and independently re-reviewed; do not rewrite or retarget them automatically. This hotfix does not certify operational rollback, real browser, Sepolia, wallet readiness or production activation.
