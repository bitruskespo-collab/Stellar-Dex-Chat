#!/usr/bin/env node
/**
 * Run:  PAYOUT_API_BASE_URL=... PAYOUT_API_KEY=sk_test_... node index.mjs
 * CI:   node index.mjs --dry-run   (no network, no credentials needed)
 */
import { randomUUID } from 'node:crypto';
import {
  createPayoutIntent,
  readConfig,
  syntheticPayoutIntent,
  trackPayoutStatus,
} from './client.mjs';

if (process.argv.includes('--dry-run')) {
  // Verified in CI: config validation + synthetic payload shape, offline.
  const config = readConfig({
    PAYOUT_API_BASE_URL: 'https://staging-api.stellar-dex-chat.org/v1',
    PAYOUT_API_KEY: 'sk_test_synthetic_example_key',
  });
  console.log('dry-run ok:', config.baseUrl, syntheticPayoutIntent());
  process.exit(0);
}

const config = readConfig();
// One stable key per logical payout; persist it with your order record so
// retries replay instead of double-paying.
const idempotencyKey = process.env.PAYOUT_IDEMPOTENCY_KEY ?? randomUUID();

try {
  const intent = await createPayoutIntent(config, idempotencyKey);
  console.log('payout intent:', intent.reference, intent.status);
  const final = await trackPayoutStatus(config, intent.reference);
  console.log('authoritative status:', final.reference, final.status);
} catch (error) {
  // Documented error handling: retryable errors may be retried with the
  // SAME idempotency key; conflicts must be reconciled via status lookup.
  console.error(error.name, error.status ?? '', error.code ?? '', error.message);
  console.error(
    error.retryable
      ? `Retry later with the same Idempotency-Key: ${idempotencyKey}`
      : 'Do not retry blindly; check authoritative status first.',
  );
  process.exitCode = 1;
}
