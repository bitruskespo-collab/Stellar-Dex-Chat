# dex_with_fiat_frontend

Frontend for the Dechat DEX with fiat on/off-ramp, chat, event projection, payout APIs, provider calls, and contract interactions.

## Beneficiary verification outcomes (#392)

Beneficiary verification results are rendered as one of four distinct user-visible states. Raw provider responses, provider error codes, and beneficiary account details are never shown in rendered text.

| State | User-visible meaning | Retry guidance |
| --- | --- | --- |
| Verified | The beneficiary account was verified and can receive payouts. | No retry needed. |
| Rejected | The beneficiary account could not be verified. | Review the beneficiary details and submit a new verification request. |
| Inconclusive | The provider could not determine a result. | Wait briefly and retry verification; if it persists, contact support. |
| Unavailable | Verification is temporarily unavailable. | Retry later; no beneficiary changes are required. |

### Operator configuration

- Provider verification outcomes are mapped to the four states above before rendering; unmapped or malformed provider responses fall back to `Unavailable`.
- Provider codes and account identifiers are logged only in server-side diagnostics and must not be included in user-facing messages.
- Corridor-specific success and failure cases are covered by automated tests to ensure state mapping and redaction behavior.

## Provider bank-directory normalization (#393)

Provider bank catalogs are normalized into one stable schema before being shown to users or used for payout routing. Each normalized entry contains:

| Field | Meaning |
| --- | --- |
| `code` | Canonical bank code used for routing and deduplication. |
| `displayName` | User-visible bank name. |
| `market` | Destination-market identifier preserved from the corridor/provider response. |
| `sourceFreshness` | Timestamp/age of the provider catalog the entry came from. |

### Operator configuration

- Normalization is applied per corridor; destination-market identifiers from the provider response are preserved rather than overwritten by the corridor default.
- Duplicate entries are resolved deterministically (canonical code + market, keeping the freshest source) so repeated provider responses produce stable output.
- Malformed entries (missing code, name, or market) are dropped deterministically and never surfaced to users.
- Corridor-specific success and failure cases, plus provider variants, are covered by fixture tests.

### User-visible behavior

- Users see a single consistent bank list per corridor with canonical codes and display names, regardless of which provider supplied the catalog.
- Stale or malformed provider entries are omitted rather than shown as broken options.

## Payout quote snapshot binding (#394)

Every payout quote records the destination market and payout method used to calculate it. Transfer initiation validates the submitted beneficiary against that snapshot before any payout is created.

### Operator configuration

- Quote snapshots persist `destinationMarket` and `payoutMethod` alongside the quoted amounts and fees; these fields are immutable once the quote is issued.
- Transfer initiation rejects requests where the submitted beneficiary's destination market or payout method differs from the quote snapshot, returning a validation error instead of creating a payout.
- Quote snapshots carry an expiry; transfer initiation rejects expired snapshots and requires the user to request a fresh quote.
- Corridor-specific success and failure cases, including beneficiary mutation after quote creation and expired snapshots, are covered by integration tests.

### User-visible behavior

- If the beneficiary's destination or payout method changes after a quote is created, the user is prompted to request a new quote rather than proceeding with a mismatched payout.
- Expired quotes cannot be used to initiate a transfer; the user is asked to refresh the quote.

## Cross-service load and capacity limits (#534)

This document defines the capacity model, budgets, load-test profiles, and operator indicators for each critical service boundary. Limits are configured and tested rather than inferred.

### Traffic profiles and concurrency limits

| Boundary | Traffic profile | Concurrency limit | Notes |
| --- | --- | --- | --- |
| Chat API routes | Bursty, user-driven | 50 concurrent requests / instance | Per-user rate limit 10 req/s |
| SSE connections | Long-lived, fan-out | 500 concurrent streams / instance | Slow-client disconnect after 30s without drain |
| Event projection / ingestion | Sustained, ordered | 200 events/s / worker | Bounded replay queue (10k events) |
| Payout APIs | Bursty, idempotent | 20 concurrent requests / instance | Idempotency key required |
| Provider sandbox calls | Bursty, external | 10 concurrent calls / instance | Circuit breaker per provider |
| Contract interactions | Sustained, RPC-bound | 25 concurrent calls / instance | Retry with jitter, capped |

### Timeout, queue, retry, and circuit-breaker budgets

| Boundary | Timeout | Queue bound | Retry budget | Circuit breaker |
| --- | --- | --- | --- | --- |
| Chat API | 5s | 100 requests | 2 retries, 100ms base, jitter | 50% errors over 30s -> open 15s |
| SSE | 30s idle | 1k pending events / client | Reconnect with backoff (1s..30s) | N/A |
| Event projection | 10s per batch | 10k events replay queue | 3 retries, exponential backoff | 5 consecutive failures -> open 30s |
| Payout API | 10s | 50 requests | 2 retries, idempotent only | 25% errors over 60s -> open 30s |
| Provider calls | 8s | 20 requests | 2 retries, 200ms base, jitter | 3 consecutive failures -> open 20s |
| Contract calls | 15s | 25 requests | 3 retries, capped 2s backoff | 5 consecutive failures -> open 30s |

All retries use exponential backoff with jitter and a hard cap to prevent retry storms. All in-memory queues are bounded; overflow applies backpressure (429/503) rather than unbounded growth.

### Graceful degradation and backpressure

- **Slow dependencies**: requests time out at the configured budget and return a predictable `503` with `Retry-After`; circuit breakers open to shed load.
- **Burst traffic**: bounded queues reject excess with `429`; SSE clients receive a `retry` hint and reconnect with backoff.
- **SSE slow clients**: streams that cannot drain within the idle budget are disconnected; replay resumes from the last acknowledged event ID.
- **Event indexer catch-up**: replay queue is bounded; catch-up is throttled to the configured events/s budget.
- **Provider bursts**: per-provider circuit breakers isolate failures; sandbox flows fail fast with a clear user outcome.

### Load tests

Load tests use k6 (or the repository-standard runner) with the following profiles:

- `api-routes`: burst (0->200 VUs in 10s), sustained (100 VUs for 5m), slow-dependency (injected 2s latency).
- `sse`: 500 concurrent streams, slow-client (no reads for 30s), reconnect storm (all clients reconnect within 5s).
- `event-ingestion`: sustained 200 events/s, catch-up from 10k backlog, dependency saturation.
- `provider-sandbox`: burst 50 concurrent calls, provider fault injection (50% errors), circuit-breaker open/close cycles.

Each profile asserts: no unbounded memory growth, bounded queue depth, no retry storm (retry rate < 2x baseline), and predictable degradation status codes.

### Repeatable benchmark and baseline

Run the load profiles against a fixed environment and record:

- p50/p95/p99 latency per boundary
- error rate and degradation status distribution
- queue depth high-water mark
- circuit-breaker open duration
- memory high-water mark

Store the baseline alongside the load-test results so regressions are detectable.

### Operator indicators

Expose and alert on:

- Request rate, error rate, and p95 latency per boundary
- Queue depth and rejection (429/503) rate
- Circuit-breaker state transitions
- SSE active connections, slow-client disconnects, and reconnect rate
- Event projection lag and replay queue depth
- Provider call failure rate and retry rate

### Scaling assumptions

- Horizontal scaling per stateless API instance; SSE and event workers scale by connection/partition count.
- Shared bounded queues are backed by the configured broker; no unbounded in-memory growth is permitted.
- Capacity limits above are per instance and must be re-validated when instance sizing changes.
