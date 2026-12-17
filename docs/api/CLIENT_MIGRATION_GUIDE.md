# Client migration guide — payout API (#487)

Supported contract: OpenAPI `docs/api/payout-openapi.yaml` version **1.1.0**, transport
version `X-API-Version: v1` (optional; missing selects v1; unsupported returns HTTP 406
`UNSUPPORTED_API_VERSION`). Examples below use synthetic credentials and the starter kit
in `examples/integration-starter-kit/`.

## Breaking changes

- Removing/renaming fields, changing field types, or adding required headers requires a
  major version bump; no v1 field is removed until its deprecation notice has been active
  at least 6 months and compatibility tests pass.
- When a new major version ships, this guide gains a per-version table (change, affected
  endpoints, required client action, deadline) before the version is enabled.

## Idempotency requirements (never duplicate a payout intent)

- Mint **one** `Idempotency-Key` (UUID) per payout intent and reuse it across retries,
  timeouts, and version migration. Never mint a new key to "retry" an ambiguous outcome.
- On timeout/unknown outcome, reconcile with `GET /payouts/{reference}/status` before any
  resubmission; the status endpoint is authoritative, webhooks are hints.
- Keep the `X-Correlation-Id` of every attempt; diagnostics (#486) are retrieved by it.

```js
import { createClient } from '../../examples/integration-starter-kit/client.mjs';
const client = createClient({ environment: 'sandbox', apiKey: 'sbx_synthetic_example_key' });
const key = crypto.randomUUID(); // once per intent, persisted with the intent
await client.initiatePayout({ reference: 'synthetic-ref-1' }, key);
```

## Webhook version handling

- Verify HMAC-SHA512 over the raw body before parsing (see starter kit `webhook.mjs`);
  enforce the 5-minute freshness window and deduplicate by event id.
- Accept the current and previous signing secrets during rotation overlap; reject stale
  signatures as hard failures, never reprocess a captured payload.
- Pin the webhook payload version you handle; unknown event types are acknowledged and
  ignored, not treated as payout state changes.

## Rollback constraints

- Rolling back a client version is safe only while it keeps sending the **same**
  idempotency keys for in-flight intents; a rollback that regenerates keys can duplicate payouts.
- Intents created under a newer contract version must be reconciled to a terminal state
  (via status) before downgrading the client that owns them.
- Environment selection stays explicit during rollback (#484): sandbox credentials and
  base URLs must never be pointed at production, or vice versa.
