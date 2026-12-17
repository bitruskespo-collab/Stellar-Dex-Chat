# Payout API client helpers and scoped credentials

Synthetic examples only. Helpers live in
`Dechat/dex_with_fiat_frontend/src/lib/payout/client/`.

## Idempotency (#468)

Mint one key per payout intent. Retry the same intent — including after a
timeout where the response was lost — with the **same** key; the server
returns the original payout instead of creating a duplicate. Change any
field and it is a new intent with a new key.

```ts
import { MemoryIdempotencyKeyStore, sendWithIdempotency } from '@/lib/payout/client';

const store = new MemoryIdempotencyKeyStore();
const intent = { amount: '100.00', currency: 'NGN', recipientAccount: '0123456789', bankCode: '000' };
const payout = await sendWithIdempotency(intent, (key) =>
  fetch('https://api.example.invalid/v1/payouts/initiate', {
    method: 'POST',
    headers: { 'Idempotency-Key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify(intent),
  }).then((r) => r.json()),
  { store },
);
```

## Stable-cursor pagination (#469)

`collectCursorPages` / `paginateCursor` pass filters and opaque cursor
tokens through untouched, stop at page/item bounds, drop records repeated
by insertions between pages, and terminate if a cursor stops advancing.

```ts
import { collectCursorPages } from '@/lib/payout/client';

const payouts = await collectCursorPages(
  ({ cursor, limit, filters }) => listPayouts({ cursor, limit, ...filters }),
  { filters: { status: 'SUCCESS' }, limit: 50, maxPages: 100 },
);
```

## Rate-limit metadata (#470)

Responses carry bounded headers with stable semantics, documented in
`payout-openapi.yaml`: `X-RateLimit-Limit`, `X-RateLimit-Remaining`
(never above the limit), `X-RateLimit-Reset` (epoch seconds), and
`Retry-After` (1–3600s, only when throttled). Internal quota
implementation is not exposed. Parse with `parseRateLimitHeaders`.

## Scoped credentials (#471)

External consumers get credentials with narrow scopes:
`payouts:read`, `payouts:write`, `webhooks:read`, `webhooks:write`,
`sandbox:write`. A credential cannot exceed its declared scopes, can be
revoked or expire, and only a salted SHA-256 hash is stored — the secret
(`sdc_<prefix>.<secret>`) is shown once at issuance. Send it as
`Authorization: Bearer <secret>` and keep it in a secret manager.
