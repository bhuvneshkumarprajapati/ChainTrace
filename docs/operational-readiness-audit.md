# Operational readiness audit — isolated candidate

Scope: current main 46027581eb48f8b4a1f2f0fa6b62a0c31895f3db and exact patched PR #22 46c48831d50f3a04d2d01549988b61d53367e5ce. Static source review and disposable CI only; no live DB, production secrets, traffic, production transactions or deployment inspected or modified. The stack pins PR #22 as the only additional CI base and labels its synthetic merge separately; main rules remain unchanged. Retarget/review and rerun after prerequisites land; remove the temporary stack pin when no longer needed.

## Implemented
- Validate credential and registration field types before queries and hashing; preserve CUSTOMER-only public registration. Registration caps bcrypt input at 72 UTF-8 bytes; old login behavior for longer string passwords retained. Catch email uniqueness race as 409.
- Bounded request parser errors map to 400/413/415; no reflected arbitrary URL in 404; generic uncaught 500; preserve CORS denial 403. Explicit body limits retain Express defaults.
- Structured per-request IDs, duration, outcome and fixed route category, including parser and CORS failures; no raw query, body, dynamic identifiers or client-provided request IDs. Not a metrics exporter or external alerting system. Existing controller logs outside this scope may still contain sensitive details.
- Remove raw exception details from product/supply-chain 500 response bodies and redundant full product count/log on every public listing.
- Tests use actual loopback Express and stubbed model calls; no real data. All prior CI/security policies and aggregate gate remain intact; stack candidate not main release evidence.

## Prioritized remaining work (not authorization)
| Priority | Source evidence | Next action / prerequisite |
| --- | --- | --- |
| P0 | PR #21 security hotfix not merged, approval pending | Trusted human review and separate authorized deployment; verify exact live identity. |
| P0 | supplyChainRoutes POST / accepts operational roles; createSupplyChainEvent accepts caller event type, transaction hash and toUser, creates DB event without ownership/receipt validation | Design scope and canonical receipt validation; test against isolated fixtures and existing UI, no changes to legacy signer or execution flags here. |
| P0 | legacy blockchainService obtains keys from environment; product registration and transfer span chain and Mongo writes | Preserve keys and current gates; independent reconciliation, user-signed migration evidence and recovery approval required. |
| P1 | verificationRoutes public POST / creates verification and notification; no route limiter | Preserve public customer verification contract; confirm proxy trust boundaries, then bounded rate limiting, deduplication and abuse tests. Do not blindly trust forwarded IP. |
| P1 | public products/history/verification populate user email and other fields | Review frontend and data minimization policy before removing fields; distinguish public and authenticated projections. |
| P1 | productController, notificationController, userRoutes, verification history have unbounded list queries; models lack query-shape indexes for several filters/sorts | Define cursor pagination contract, synthetic explain plans and reviewed non-unique index migration (no production index writes here). AuditLog already limits to 200. |
| P1 | userRoutes role/delete audit errors are tolerated; product/transfer multi-system changes may partially succeed | Design transactional audit + reconciliation without changing production data. |
| P1 | health checks Mongoose readyState only; no live ping/timeout, graceful shutdown or approved external alerting | Preserve existing smoke contract; add separately reviewed bounded dependency readiness, shutdown and external alert delivery; assess platform behavior. |
| P1 | auth limiter per process; no explicit proxy trust setup | Review actual Render topology before proxy configuration; evaluate shared limiter storage and token revocation policy. |
| P1 | operational-evidence-status: real MetaMask, independent Sepolia, authorized wallet inventory, signed reviews and recovery gates outstanding | Collect only approved isolated/read-only evidence. PR #20 recovery increment remains separate; no claim of production recovery certification. |
| P2 | raw error/logging in other controllers, no retention/alert thresholds verified | Redaction review, metrics/alert thresholds and privacy retention plan; verify in staging before release. |

No merge, deploy, activation, database migration, external notifications or signing-key changes. Independent review, current-base CI and explicit authorization remain mandatory.
