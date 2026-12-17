# Payout API TypeScript client

Typed client generated reproducibly from `docs/api/payout-openapi.yaml`.
The package version maps to the API contract version (`1.1.0`); a contract
version bump requires regenerating and bumping this package to match.

## Regenerate

```bash
node packages/payout-client/scripts/generate.mjs
```

`src/generated.ts` is generated output — never hand-edit it. CI runs
`scripts/generate.mjs --check` and fails when the committed output is stale
relative to the contract.

## Usage (synthetic values)

```ts
import { PayoutClient } from '@stellar-dex-chat/payout-client';

const client = new PayoutClient({
  baseUrl: 'https://staging-api.stellar-dex-chat.org/v1',
  apiKey: process.env.PAYOUT_API_KEY!,
});

const payout = await client.initiatePayout(
  {
    txHash: 'synthetic-tx-hash',
    contractId: 'synthetic-contract',
    amount: '100.00',
    currency: 'NGN',
    recipientAccount: '0000000000',
    bankCode: '000',
  },
  crypto.randomUUID(), // Idempotency-Key, required by the contract
);

const status = await client.getPayoutStatus(payout.reference);
```

Requests pin `X-API-Version` to the contract major version and send the
credential only as a Bearer header. Errors surface as `PayoutApiError` with
the HTTP status; provider response bodies are not echoed.
