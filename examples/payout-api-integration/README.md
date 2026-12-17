# Minimal payout API integration example

Creates an **idempotent payout intent** and tracks its **authoritative
status** against the payout API contract in
[`docs/api/payout-openapi.yaml`](../../../docs/api/payout-openapi.yaml)
(contract version 1.1.0). All values are synthetic; credentials come from
environment variables only. **Never commit a live key** — the example
refuses `sk_live_*` keys outright.

## Run it

```bash
export PAYOUT_API_BASE_URL="https://staging-api.stellar-dex-chat.org/v1"
export PAYOUT_API_KEY="sk_test_..."   # sandbox/test key only
# Optional: reuse a stable key per logical payout so retries replay:
export PAYOUT_IDEMPOTENCY_KEY="$(uuidgen)"
node index.mjs
```

Offline check (also run in CI, no network or credentials needed):

```bash
node index.mjs --dry-run
node --test client.test.mjs
```

## Error handling

- `409` idempotency conflict — do **not** retry with a new key (double-pay
  risk); fetch authoritative status for the original reference.
- `429` / `5xx` — retryable with backoff, always with the **same**
  `Idempotency-Key`.
- Polling that ends non-terminal — reconcile later via
  `GET /payouts/{reference}/status`; never re-create under a new key.
- Sandbox outcomes (success, delayed completion, rejection,
  timeout ambiguity) can be rehearsed deterministically — see
  [`docs/api/PAYOUT_SANDBOX.md`](../../../docs/api/PAYOUT_SANDBOX.md).
