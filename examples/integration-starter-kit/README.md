# Integration starter kit (#485)

Synthetic credentials only — every example runs as-is: `node client.mjs`, `node webhook.mjs`.

- **Environment first (#484):** pass `environment: 'sandbox' | 'production'` explicitly. Sandbox base URL `https://staging-api.stellar-dex-chat.org/v1`, production `https://api.stellar-dex-chat.org/v1`. Mixed credential/environment pairs fail fast.
- **Idempotency:** one `Idempotency-Key` (UUID) per payout intent, reused on every retry. A new key for the same intent can duplicate a payout.
- **Retries:** retry only 429/502+/network failures, always with the same idempotency key and correlation ID per attempt.
- **Webhook verification:** HMAC-SHA512 hex over the raw body, constant-time compare, 5-minute freshness window; verify before parsing, deduplicate by event id, treat stale signatures as hard failures.
- **Status reconciliation:** webhooks are hints; `GET /payouts/{reference}/status` is authoritative. Reconcile after any ambiguous outcome instead of resubmitting.
- **Diagnostics (#486):** keep the `X-Correlation-Id` from each response; authorized workspace users can retrieve a privacy-safe diagnostic record by that ID.
- **Migrating versions:** see `docs/api/CLIENT_MIGRATION_GUIDE.md`.
