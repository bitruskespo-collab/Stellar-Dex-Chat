/**
 * Webhook signature verification (#485), matching the implemented semantics:
 * HMAC-SHA512 hex (128 chars) over the RAW body, constant-time compare,
 * 5-minute timestamp freshness window, verify BEFORE parsing/acting.
 * Run: node webhook.mjs
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyWebhook({ rawBody, signature, timestamp, secret, maxAgeMs = 5 * 60 * 1000, now = Date.now() }) {
  if (!signature || !/^[0-9a-fA-F]{128}$/.test(signature)) return { valid: false, error: 'malformed_signature' };
  if (timestamp && Math.abs(now - Number(timestamp)) > maxAgeMs) return { valid: false, error: 'stale_signature' };
  const expected = createHmac('sha512', secret).update(rawBody).digest('hex');
  const ok = timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(signature.toLowerCase(), 'hex'));
  return ok ? { valid: true } : { valid: false, error: 'invalid_signature' };
}

/** Deduplicate deliveries by event id; replayed deliveries must be no-ops. */
export function createEventDeduplicator() {
  const seen = new Set();
  return (eventId) => (seen.has(eventId) ? false : (seen.add(eventId), true));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const secret = 'sbx_synthetic_webhook_secret';
  const rawBody = JSON.stringify({ event: 'transfer.success', data: { reference: 'synthetic-ref-1' } });
  const signature = createHmac('sha512', secret).update(rawBody).digest('hex');
  console.log(verifyWebhook({ rawBody, signature, timestamp: String(Date.now()), secret }));
}
