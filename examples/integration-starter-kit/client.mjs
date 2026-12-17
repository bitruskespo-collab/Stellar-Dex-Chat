/**
 * Integration starter kit (#485) — synthetic credentials only.
 * Covers explicit environment selection (#484), idempotency, retries,
 * and status reconciliation. Run: node client.mjs
 */
import { randomUUID } from 'node:crypto';

const BASE_URLS = {
  sandbox: 'https://staging-api.stellar-dex-chat.org/v1', // SANDBOX (synthetic)
  production: 'https://api.stellar-dex-chat.org/v1',     // PRODUCTION (live money)
};

export function createClient({ environment, apiKey, fetchImpl = fetch } = {}) {
  if (!environment || !(environment in BASE_URLS)) {
    throw new Error('Set environment explicitly to "sandbox" or "production" before submitting a financial request.');
  }
  if (environment === 'sandbox' && /(_live_|^live_)/.test(apiKey ?? '')) {
    throw new Error('Mixed environment: live credential supplied for sandbox. Refusing to start.');
  }
  if (environment === 'production' && /^(sbx_|sk_test_|test_)/.test(apiKey ?? '')) {
    throw new Error('Mixed environment: sandbox credential supplied for production. Refusing to start.');
  }
  const baseUrl = BASE_URLS[environment];

  async function request(path, { method = 'GET', body, idempotencyKey } = {}) {
    let lastError;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetchImpl(`${baseUrl}${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'X-API-Version': 'v1',
            'X-Correlation-Id': randomUUID(),
            ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
            'Content-Type': 'application/json',
          },
          body: body ? JSON.stringify(body) : undefined,
        });
        if (res.status === 429 || res.status >= 502) { lastError = new Error(`HTTP ${res.status}`); continue; }
        return { status: res.status, data: await res.json().catch(() => ({})) };
      } catch (err) { lastError = err; } // network error: safe to retry ONLY with same idempotency key
    }
    throw lastError;
  }

  return {
    environment,
    /** One idempotency key per payout intent; reuse it on every retry, never mint a new one for the same intent. */
    initiatePayout(intent, idempotencyKey = randomUUID()) {
      return request('/payouts/initiate', { method: 'POST', body: intent, idempotencyKey });
    },
    /** Status reconciliation: the authoritative state; webhooks are hints, this is truth. */
    getPayoutStatus(reference) {
      return request(`/payouts/${encodeURIComponent(reference)}/status`);
    },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const client = createClient({ environment: 'sandbox', apiKey: 'sbx_synthetic_example_key' });
  console.log(`Starter kit client ready for ${client.environment} (synthetic credentials, no request sent).`);
}
