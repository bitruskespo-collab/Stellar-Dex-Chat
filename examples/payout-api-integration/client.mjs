/**
 * Minimal payout API integration example (issue #482).
 *
 * Creates an idempotent payout intent and tracks its authoritative status.
 * Credentials come from environment variables only; all values below are
 * synthetic. Never put a live key in source control.
 *
 * Env:
 *   PAYOUT_API_BASE_URL  e.g. https://staging-api.stellar-dex-chat.org/v1
 *   PAYOUT_API_KEY       sandbox/test key only (sk_test_...)
 */

const TERMINAL = new Set(['SUCCESS', 'FAILED', 'DISPUTED']);

export function readConfig(env = process.env) {
  const baseUrl = (env.PAYOUT_API_BASE_URL ?? '').replace(/\/$/, '');
  const apiKey = env.PAYOUT_API_KEY ?? '';
  if (!baseUrl) throw new Error('PAYOUT_API_BASE_URL is required.');
  if (!apiKey) throw new Error('PAYOUT_API_KEY is required (sandbox key only).');
  if (apiKey.startsWith('sk_live_') || apiKey.includes('_live_')) {
    throw new Error('Refusing to run the example with a live key.');
  }
  return { baseUrl, apiKey };
}

/** Synthetic payout intent. Replace with your own verified deposit data. */
export function syntheticPayoutIntent() {
  return {
    schemaVersion: 'v1',
    txHash: 'synthetic-tx-hash-0001',
    contractId: 'synthetic-contract-id',
    amount: '1000.00',
    currency: 'NGN',
    recipientAccount: '0123456789',
    bankCode: '058',
  };
}

export class PayoutApiError extends Error {
  constructor(status, body) {
    super(`Payout API error ${status}: ${body?.error?.message ?? 'unknown'}`);
    this.name = 'PayoutApiError';
    this.status = status;
    this.code = body?.error?.code;
    // 409 = idempotency conflict: fetch authoritative status, do not retry
    // with a new key (that could double-pay). 429/5xx are retryable with
    // the SAME idempotency key after backoff.
    this.retryable = status === 429 || status >= 500;
  }
}

async function request(fetchImpl, config, path, init = {}) {
  const res = await fetchImpl(`${config.baseUrl}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${config.apiKey}`,
      'x-api-version': 'v1',
      ...(init.headers ?? {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new PayoutApiError(res.status, body);
  return body;
}

/**
 * Create (or replay) a payout intent. The caller supplies a stable
 * idempotency key per logical payout; replays return the same intent.
 */
export async function createPayoutIntent(
  config,
  idempotencyKey,
  intent = syntheticPayoutIntent(),
  fetchImpl = fetch,
) {
  if (!idempotencyKey) throw new Error('idempotencyKey is required.');
  return request(fetchImpl, config, '/payouts/initiate', {
    method: 'POST',
    headers: { 'idempotency-key': idempotencyKey },
    body: JSON.stringify(intent),
  });
}

export async function getPayoutStatus(config, reference, fetchImpl = fetch) {
  return request(
    fetchImpl,
    config,
    `/payouts/${encodeURIComponent(reference)}/status`,
  );
}

/** Poll authoritative status until terminal or attempts run out. */
export async function trackPayoutStatus(
  config,
  reference,
  { attempts = 10, delayMs = 2000, fetchImpl = fetch, sleep } = {},
) {
  const wait = sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  let last;
  for (let i = 0; i < attempts; i++) {
    last = await getPayoutStatus(config, reference, fetchImpl);
    if (TERMINAL.has(last.status)) return last;
    if (i < attempts - 1) await wait(delayMs);
  }
  // Non-terminal after polling: surface it; reconcile later, never re-create
  // the payout under a new idempotency key.
  return last;
}
