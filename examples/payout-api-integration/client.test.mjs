import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createPayoutIntent,
  PayoutApiError,
  readConfig,
  trackPayoutStatus,
} from './client.mjs';

const config = { baseUrl: 'https://staging.example/v1', apiKey: 'sk_test_x' };
const json = (status, body) => ({
  ok: status < 300,
  status,
  json: async () => body,
});

test('config requires env credentials and refuses live keys', () => {
  assert.throws(() => readConfig({}), /PAYOUT_API_BASE_URL/);
  assert.throws(
    () =>
      readConfig({
        PAYOUT_API_BASE_URL: 'https://x',
        PAYOUT_API_KEY: 'sk_live_nope',
      }),
    /live key/,
  );
});

test('create sends idempotency key and synthetic intent', async () => {
  let seen;
  const out = await createPayoutIntent(config, 'key-1', undefined, async (url, init) => {
    seen = { url, init };
    return json(200, { reference: 'ref-1', status: 'PENDING' });
  });
  assert.equal(out.reference, 'ref-1');
  assert.equal(seen.init.headers['idempotency-key'], 'key-1');
  assert.equal(JSON.parse(seen.init.body).recipientAccount, '0123456789');
});

test('errors are classified: 409 not retryable, 429 retryable', async () => {
  await assert.rejects(
    createPayoutIntent(config, 'k', undefined, async () =>
      json(409, { error: { code: 'IDEMPOTENCY_CONFLICT', message: 'dup' } }),
    ),
    (e) => e instanceof PayoutApiError && e.retryable === false,
  );
  await assert.rejects(
    createPayoutIntent(config, 'k', undefined, async () => json(429, {})),
    (e) => e instanceof PayoutApiError && e.retryable === true,
  );
});

test('tracking polls authoritative status until terminal', async () => {
  const statuses = ['PENDING', 'PROCESSING', 'SUCCESS'];
  const final = await trackPayoutStatus(config, 'ref-1', {
    attempts: 5,
    sleep: async () => {},
    fetchImpl: async () =>
      json(200, { reference: 'ref-1', status: statuses.shift() }),
  });
  assert.equal(final.status, 'SUCCESS');
});
