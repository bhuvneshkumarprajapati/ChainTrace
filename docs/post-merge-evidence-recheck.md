# PR #18 — post-merge evidence recheck (disabled foundation)

The first increment is a read-only smoke observation of the PR #17 production base `46027581eb48f8b4a1f2f0fa6b62a0c31895f3db`. The CI job checks out that exact reviewed base, not the proposed branch's smoke implementation. It uses fixed HTTPS GET endpoints, an empty credential environment, and no writes or wallet keys. The raw report and exit code must be inspected even when the job is green. A passing report is an observation, not proof of deployed commit identity: independently bracket its timestamp with the Render live deployment and Vercel production alias on the exact base commit. If the base changes, the pinned step skips; no evidence may be inferred from a skip.

## Evidence still required before activation

- Actual MetaMask extension coverage of the authorized registry, including permit concealment, rejection, successful signing, exact transaction confirmation and operator-signed halt. Use a reviewed extension digest, fresh disposable profile, local chain 31337 and externally reviewed network isolation; never import production seed material.
- Independently reviewed live Sepolia providers and a historical operation with pinned chain, code, receipt, canonical block and event provenance. The two local RPC views of one Hardhat instance are not independent production evidence.
- Approved wallet cohort assessment, signed recovery certification and distinct trusted reviewer approvals bound to the exact release. Synthetic fixture approvals are not operational approvals.
- Durable legacy signer exclusion in live production and a reviewed migration/cutover strategy remain prerequisites for any activation. An issued permit cannot be revoked merely by an API halt; a mined halt or expiry is required.

This increment changes no runtime code, deployed contract, production setting, signing key or database. Do not merge automatically. Do not deploy production contracts or enable production execution. If the CI observation is unavailable or fails, record that result without substituting simulated evidence.
