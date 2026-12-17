# Outbound payout webhooks

Authorized integrations can subscribe to normalized payout lifecycle changes
delivered to a configured HTTPS endpoint. Implementation:
`Dechat/dex_with_fiat_frontend/src/lib/payout/outboundWebhooks/`.

## Subscriptions and endpoint verification

Subscriptions are scoped to a workspace and start **inactive**. Before any
payout data is sent, the endpoint must prove ownership: we `POST`
`{ "type": "webhook.endpoint_challenge", "token": "whc_..." }` and the
endpoint must answer `2xx` with `{ "token": "whc_..." }` echoing the token.
Challenges are single-use and expire after 15 minutes; redirects are never
followed, and a failed challenge leaves the endpoint inactive.

Endpoint URLs must be HTTPS, carry no credentials, and must not resolve to
private, loopback, link-local, or otherwise reserved addresses (checked at
setup and again at activation to guard against DNS rebinding).

## Events

Event types: `payout.initiated`, `payout.pending`, `payout.succeeded`,
`payout.failed`, `payout.reversed`, `payout.cancelled`.

```json
{
  "id": "evt_9f2c…",
  "type": "payout.succeeded",
  "schemaVersion": "1",
  "createdAt": "2026-01-01T00:00:00.000Z",
  "workspaceId": "ws_example",
  "data": {
    "payoutReference": "pay_example_1",
    "previousStatus": "pending",
    "status": "success",
    "sequence": 3,
    "amountMinor": 12500,
    "currency": "NGN"
  }
}
```

Payloads are built from an allow-list: beneficiary names, bank identifiers,
provider references, and secrets are never included. Event IDs are stable —
re-publishing or retrying the same transition reuses the same `id`, so
receivers should deduplicate on it.

## Delivery guarantees

Delivery is **at-least-once**. Publishing writes to a durable outbox, so
payout processing never waits on subscribers. A worker delivers due events
with a 10s timeout and bounded exponential backoff (30s doubling, capped at
6h, 8 attempts), retrying on timeouts, network errors, `408`, `429`, and
`5xx`. Other `4xx` responses, or exhausting the attempts, dead-letter the
delivery for operator review. Retries resend the exact same body bytes and
event ID; only the signature timestamp is refreshed.

## Signing and rotation

Each delivery carries:

```
X-Webhook-Event-Id: evt_9f2c…
X-Webhook-Event-Type: payout.succeeded
X-Webhook-Signature: t=1700000000,kid=key_1,v1=<hex hmac-sha256>
```

`v1` is HMAC-SHA256, keyed with the subscription signing secret, over
`<t>.<exact transmitted bytes>`. Receivers must verify against the raw body
(never a re-serialized object), compare in constant time, and reject
timestamps more than 5 minutes from their clock to prevent replay.

During secret rotation, deliveries are signed with both the outgoing and
incoming keys (entries joined with `;`) for a 24h overlap window, after
which the old key is retired. Accept a delivery if any non-retired key
verifies.
