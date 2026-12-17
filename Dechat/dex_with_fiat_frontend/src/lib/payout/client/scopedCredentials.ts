/**
 * Scoped credentials for external API consumers (#471).
 *
 * Each credential carries narrowly declared scopes and can never exceed
 * them. Only a salted SHA-256 hash of the secret is stored — the plaintext
 * is returned once at issuance and is non-recoverable afterwards.
 * Credentials can be revoked or expire, and verification is constant-time.
 */
import crypto from 'crypto';

export const API_SCOPES = [
  'payouts:read',
  'payouts:write',
  'webhooks:read',
  'webhooks:write',
  'sandbox:write',
] as const;

export type ApiScope = (typeof API_SCOPES)[number];

export interface ScopedCredentialRecord {
  id: string;
  /** Public lookup prefix, safe to log. Never the secret itself. */
  prefix: string;
  ownerId: string;
  scopes: readonly ApiScope[];
  /** Salted hash only; plaintext is never persisted. */
  secretHash: string;
  salt: string;
  createdAt: number;
  expiresAt: number | null;
  revokedAt: number | null;
}

export interface IssuedCredential {
  record: ScopedCredentialRecord;
  /** Shown once to the owner; store it in a secret manager immediately. */
  secret: string;
}

const hashSecret = (salt: string, secret: string) =>
  crypto.createHash('sha256').update(`${salt}:${secret}`).digest('hex');

export function issueScopedCredential(input: {
  ownerId: string;
  scopes: readonly ApiScope[];
  expiresAt?: number | null;
  now?: number;
}): IssuedCredential {
  const scopes = [...new Set(input.scopes)];
  for (const scope of scopes) {
    if (!API_SCOPES.includes(scope)) throw new Error(`Unknown scope: ${scope}`);
  }
  if (scopes.length === 0) throw new Error('At least one scope is required');
  const id = crypto.randomUUID();
  const prefix = `sdc_${id.replace(/-/g, '').slice(0, 12)}`;
  const secret = `${prefix}.${crypto.randomBytes(32).toString('base64url')}`;
  const salt = crypto.randomBytes(16).toString('hex');
  return {
    secret,
    record: {
      id,
      prefix,
      ownerId: input.ownerId,
      scopes,
      secretHash: hashSecret(salt, secret),
      salt,
      createdAt: input.now ?? Date.now(),
      expiresAt: input.expiresAt ?? null,
      revokedAt: null,
    },
  };
}

export class ScopedCredentialStore {
  private readonly byPrefix = new Map<string, ScopedCredentialRecord>();

  add(record: ScopedCredentialRecord): void {
    this.byPrefix.set(record.prefix, record);
  }

  revoke(prefix: string, now: number = Date.now()): boolean {
    const record = this.byPrefix.get(prefix);
    if (!record || record.revokedAt !== null) return false;
    record.revokedAt = now;
    return true;
  }

  /** Returns the record only when the secret matches and is live. */
  verify(secret: string, now: number = Date.now()): ScopedCredentialRecord | null {
    const prefix = secret.split('.')[0];
    const record = prefix ? this.byPrefix.get(prefix) : undefined;
    if (!record) return null;
    const candidate = Buffer.from(hashSecret(record.salt, secret), 'hex');
    const stored = Buffer.from(record.secretHash, 'hex');
    if (candidate.length !== stored.length) return null;
    if (!crypto.timingSafeEqual(candidate, stored)) return null;
    if (record.revokedAt !== null) return null;
    if (record.expiresAt !== null && now >= record.expiresAt) return null;
    return record;
  }
}

/** A credential may act only inside its declared scopes — never beyond. */
export function authorizeScope(
  record: ScopedCredentialRecord | null,
  required: ApiScope,
  now: number = Date.now(),
): boolean {
  if (!record) return false;
  if (record.revokedAt !== null) return false;
  if (record.expiresAt !== null && now >= record.expiresAt) return false;
  return record.scopes.includes(required);
}
