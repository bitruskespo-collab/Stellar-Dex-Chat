/**
 * Idempotency helpers for the generated payout API client (#468).
 *
 * One key is minted per payout *intent*. Retrying the same intent — after a
 * timeout, a dropped connection, or a 5xx — must reuse the same key so the
 * server can return the original payout instead of creating a duplicate.
 * Changing any field of the intent is a new intent and gets a new key.
 */

export type PayoutIntent = Readonly<Record<string, unknown>>;

/** Deterministic JSON with sorted keys, so field order never changes identity. */
export function canonicalizeIntent(intent: PayoutIntent): string {
  const sort = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sort);
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
          .filter(([, v]) => v !== undefined)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => [k, sort(v)]),
      );
    }
    return value;
  };
  return JSON.stringify(sort(intent));
}

export interface IdempotencyKeyStore {
  get(fingerprint: string): string | undefined;
  set(fingerprint: string, key: string): void;
}

export class MemoryIdempotencyKeyStore implements IdempotencyKeyStore {
  private readonly keys = new Map<string, string>();
  get(fingerprint: string): string | undefined {
    return this.keys.get(fingerprint);
  }
  set(fingerprint: string, key: string): void {
    this.keys.set(fingerprint, key);
  }
}

export interface IdempotencyOptions {
  store?: IdempotencyKeyStore;
  /** Injectable for tests; defaults to crypto.randomUUID when available. */
  generateKey?: () => string;
}

function defaultGenerateKey(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  throw new Error('No secure UUID generator available; pass generateKey');
}

/**
 * Returns the stable key for an intent: the same intent always maps to the
 * same key within the store, a changed intent maps to a fresh key.
 */
export function idempotencyKeyFor(
  intent: PayoutIntent,
  options: IdempotencyOptions = {},
): string {
  const store = options.store ?? new MemoryIdempotencyKeyStore();
  const fingerprint = canonicalizeIntent(intent);
  const existing = store.get(fingerprint);
  if (existing) return existing;
  const key = (options.generateKey ?? defaultGenerateKey)();
  store.set(fingerprint, key);
  return key;
}

export interface RetryOptions extends IdempotencyOptions {
  /** Total attempts including the first. Bounded to [1, 5]. */
  maxAttempts?: number;
  /** Return false to stop retrying (e.g. validation errors). */
  shouldRetry?: (error: unknown) => boolean;
}

/**
 * Runs `send` with the intent's idempotency key, retrying transient failures
 * with the *same* key. The server deduplicates on the key, so a retry after
 * a timeout cannot create a second payout.
 */
export async function sendWithIdempotency<T>(
  intent: PayoutIntent,
  send: (idempotencyKey: string) => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const store = options.store ?? new MemoryIdempotencyKeyStore();
  const key = idempotencyKeyFor(intent, { ...options, store });
  const maxAttempts = Math.min(5, Math.max(1, options.maxAttempts ?? 3));
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await send(key);
    } catch (error) {
      lastError = error;
      if (attempt === maxAttempts) break;
      if (options.shouldRetry && !options.shouldRetry(error)) break;
    }
  }
  throw lastError;
}
