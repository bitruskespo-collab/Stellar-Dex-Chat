# Integration starter kit (#485)

Runnable synthetic examples live in `examples/integration-starter-kit/`
(`node client.mjs`, `node webhook.mjs`): explicit environment selection (#484),
idempotent payout initiation, bounded retries, HMAC-SHA512 webhook verification with
replay deduplication, and status reconciliation. Privacy-safe diagnostics by
correlation ID are described in the starter-kit README (#486); version migration and
rollback rules are in `CLIENT_MIGRATION_GUIDE.md` (#487).
