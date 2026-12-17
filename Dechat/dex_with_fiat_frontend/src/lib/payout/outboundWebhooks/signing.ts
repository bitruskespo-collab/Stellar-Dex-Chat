import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Outbound webhook signing scheme (#474).
 *
 * Header: `X-Webhook-Signature: t=<unix-seconds>,kid=<key-id>,v1=<hex>`
 * where `v1` is HMAC-SHA256 over the string `<t>.<exact transmitted bytes>`
 * keyed with the subscription signing secret. During rotation, one header
 * entry is emitted per active key (comma-separated `t=...,kid=...,v1=...`
 * groups are joined with `;`), so receivers can overlap old and new keys.
 * Receivers must reject timestamps outside the replay window.
 */
export interface WebhookSigningKey {
  id: string;
  secret: string;
  /** Epoch ms after which the key no longer signs or verifies. */
  retireAt?: number;
}

export const DEFAULT_SIGNATURE_REPLAY_WINDOW_MS = 5 * 60 * 1000;

export function signWebhookBody(
  body: string,
  keys: readonly WebhookSigningKey[],
  nowMs: number,
): string {
  const active = keys.filter(
    (key) => key.secret && (key.retireAt === undefined || key.retireAt > nowMs),
  );
  if (active.length === 0) throw new Error('no active webhook signing key');
  const timestamp = Math.floor(nowMs / 1000);
  return active
    .map((key) => {
      const digest = createHmac('sha256', key.secret)
        .update(`${timestamp}.${body}`, 'utf8')
        .digest('hex');
      return `t=${timestamp},kid=${key.id},v1=${digest}`;
    })
    .join(';');
}

export type WebhookSignatureError =
  | 'missing_signature'
  | 'malformed_signature'
  | 'stale_signature'
  | 'invalid_signature';

export interface WebhookSignatureCheck {
  valid: boolean;
  error?: WebhookSignatureError;
  keyId?: string;
}

function parseSignatureHeader(
  header: string,
): Array<{ timestamp: number; keyId: string; digest: string }> {
  const entries: Array<{ timestamp: number; keyId: string; digest: string }> =
    [];
  for (const group of header.split(';')) {
    const fields = new Map<string, string>();
    for (const part of group.split(',')) {
      const eq = part.indexOf('=');
      if (eq > 0) fields.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
    }
    const timestamp = Number(fields.get('t'));
    const keyId = fields.get('kid') ?? '';
    const digest = fields.get('v1') ?? '';
    if (
      Number.isInteger(timestamp) &&
      keyId &&
      /^[0-9a-f]{64}$/.test(digest)
    ) {
      entries.push({ timestamp, keyId, digest });
    }
  }
  return entries;
}

/**
 * Reference verifier for receivers (and tests). Covers the exact transmitted
 * bytes, enforces the replay window, accepts any non-retired key so rotation
 * can overlap, and compares digests in constant time.
 */
export function verifyOutboundWebhookSignature(options: {
  body: string;
  signatureHeader: string | null | undefined;
  keys: readonly WebhookSigningKey[];
  nowMs: number;
  replayWindowMs?: number;
}): WebhookSignatureCheck {
  const { body, signatureHeader, keys, nowMs } = options;
  const replayWindowMs =
    options.replayWindowMs ?? DEFAULT_SIGNATURE_REPLAY_WINDOW_MS;
  if (!signatureHeader) return { valid: false, error: 'missing_signature' };
  const entries = parseSignatureHeader(signatureHeader);
  if (entries.length === 0) {
    return { valid: false, error: 'malformed_signature' };
  }
  let sawFreshEntry = false;
  for (const entry of entries) {
    if (Math.abs(nowMs - entry.timestamp * 1000) > replayWindowMs) continue;
    sawFreshEntry = true;
    const key = keys.find(
      (candidate) =>
        candidate.id === entry.keyId &&
        (candidate.retireAt === undefined || candidate.retireAt > nowMs),
    );
    if (!key) continue;
    const expected = createHmac('sha256', key.secret)
      .update(`${entry.timestamp}.${body}`, 'utf8')
      .digest();
    const provided = Buffer.from(entry.digest, 'hex');
    if (
      provided.length === expected.length &&
      timingSafeEqual(provided, expected)
    ) {
      return { valid: true, keyId: key.id };
    }
  }
  return {
    valid: false,
    error: sawFreshEntry ? 'invalid_signature' : 'stale_signature',
  };
}
