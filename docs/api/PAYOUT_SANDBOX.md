# Payout API Sandbox: Scenarios, Reset, Explorer, Example

One coherent sandbox feature set for integrators (issues #480–#483).
Everything here is synthetic and sandbox-only: live credentials are refused
(`assertSandboxSecretKey`), and no production data store is referenced.

## Access rules

| Environment | Behaviour |
| --- | --- |
| Development / test | Enabled. If `PAYOUT_SANDBOX_TOKEN` is set, requests must send it as `x-sandbox-token`. |
| Production (default) | **Disabled** — routes return `404 SANDBOX_DISABLED`. |
| Production, explicitly enabled | Set `PAYOUT_SANDBOX_ENABLED=true` **and** `PAYOUT_SANDBOX_TOKEN=<sandbox token>`; requests without a matching `x-sandbox-token` get `403`. |

Entered secrets are compared in memory only, never persisted or logged, and
responses are `Cache-Control: no-store`.

## Deterministic provider scenarios (#480)

`POST /api/sandbox/scenarios` with
`{ "scenario": "...", "idempotencyKey": "<uuid>" }` always returns the same
documented state sequence for a given scenario + key (no randomness, no
network):

| Scenario | Sequence (seconds from creation) | Terminal |
| --- | --- | --- |
| `success` | PENDING 0 → PROCESSING 5 → SUCCESS 30 | `SUCCESS` |
| `delayed-completion` | PENDING 0 → PROCESSING 5 → PROCESSING 900 → SUCCESS 3600 | `SUCCESS` |
| `rejection` | PENDING 0 → PROCESSING 5 → FAILED 20 (`BENEFICIARY_REJECTED`) | `FAILED` |
| `timeout-ambiguity` | PENDING 0 → PROCESSING 5 → UNKNOWN 65 (`PROVIDER_TIMEOUT`, `requiresReconciliation: true`) | `UNKNOWN` |

`timeout-ambiguity` is deliberately non-terminal: reconcile via
authoritative status (`GET /payouts/{reference}/status`), never blind-retry
with a new idempotency key. Contract tests cover every outcome
(`src/lib/payout/sandbox/sandbox.test.ts`).

## Resettable sandbox data set (#481)

`POST /api/sandbox/reset` with `{ "namespace": "my-integration-run" }`
(and optional `x-sandbox-actor` header) resets that namespace's synthetic
users, beneficiaries, and payout records to the deterministic seed.

- **Isolation:** only the caller's namespace is affected.
- **Concurrency:** resets of one namespace are serialized; generations
  increase monotonically.
- **Audit:** every reset appends an audit entry (namespace, actor, time,
  removed counts, generation) — no secrets or PII.
- **Safety:** production namespaces (`prod`/`production`/`live`) are
  rejected, and the store is in-memory synthetic data only, so production
  data cannot be deleted through this path.

## Interactive contract explorer (#483)

`GET /api/sandbox/explorer` returns an explorer model derived from the
published OpenAPI schema ([`payout-openapi.yaml`](./payout-openapi.yaml),
contract version **1.1.0**): operations, parameters, and responses. A
version mismatch between schema and explorer fails loudly in tests instead
of serving a stale contract. Development-only / token-protected per the
access rules above; `persistSecrets: false` — explorer clients must keep
entered secrets in memory only.

## Minimal integration example (#482)

[`examples/payout-api-integration/`](../../examples/payout-api-integration/)
creates an idempotent payout intent and tracks authoritative status using
environment-variable credentials and synthetic values, with documented
error handling. Its commands (`node index.mjs --dry-run`,
`node --test client.test.mjs`) are verified in CI by
`.github/workflows/payout-example.yml`. It never includes a live key and
refuses one if supplied.
