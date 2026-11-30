# Wallet migration foundation

This PR only stores short-lived destination proof after account password reauthentication. It does not change registered addresses, reserve destination addresses, broadcast transactions, move products, or grant migration authorization.

Reconciliation reads up to 50 MongoDB-linked products on the configured Sepolia contract. It is not a complete chain inventory. Missing records, hash/owner mismatches, RPC errors, and truncation require review. Historical manufacturer addresses are immutable history, not automatically migrated.

Before execution: verify deployed contract and network, audit duplicate addresses and enforce unique active wallet bindings with a planned data migration, require fresh existing-wallet authority or a separately approved recovery process (never trust public test keys), freeze concurrent registration/transfer during execution, enumerate chain inventory independently, use explicit owner-signed transactions and confirm receipts, and implement durable audit and recovery/reconciliation state. Destination proof is not authority to move assets and must be revalidated. Existing signing flows remain unchanged.

The application never asks for a seed phrase or private key. The dashboard password is used only for account reauthentication through the authenticated API.
