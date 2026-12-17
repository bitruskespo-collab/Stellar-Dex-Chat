import { describe, it, expect } from 'vitest';
import {
  MemoryIdempotencyKeyStore,
  idempotencyKeyFor,
  sendWithIdempotency,
} from './idempotency';
import { collectCursorPages, type CursorPage } from './cursor';
import {
  boundRateLimitMetadata,
  parseRateLimitHeaders,
  rateLimitHeaders,
} from './rateLimitMetadata';
import {
  API_SCOPES,
  ScopedCredentialStore,
  authorizeScope,
  issueScopedCredential,
  type ApiScope,
} from './scopedCredentials';

describe('idempotency helpers (#468)', () => {
  const intent = { amount: '100.00', currency: 'NGN', recipientAccount: '0123456789' };

  it('reuses the same key for the same intent regardless of field order', () => {
    const store = new MemoryIdempotencyKeyStore();
    let n = 0;
    const generateKey = () => `key-${++n}`;
    const a = idempotencyKeyFor(intent, { store, generateKey });
    const b = idempotencyKeyFor(
      { recipientAccount: '0123456789', currency: 'NGN', amount: '100.00' },
      { store, generateKey },
    );
    expect(b).toBe(a);
    expect(n).toBe(1);
  });

  it('creates a new key only for a changed intent', () => {
    const store = new MemoryIdempotencyKeyStore();
    let n = 0;
    const generateKey = () => `key-${++n}`;
    const a = idempotencyKeyFor(intent, { store, generateKey });
    const b = idempotencyKeyFor({ ...intent, amount: '200.00' }, { store, generateKey });
    expect(b).not.toBe(a);
  });

  it('retry after timeout does not create a duplicate payout', async () => {
    const created = new Map<string, string>();
    let calls = 0;
    const send = async (key: string) => {
      calls += 1;
      if (!created.has(key)) created.set(key, `payout-${created.size + 1}`);
      if (calls === 1) throw new Error('timeout'); // response lost, payout exists
      return created.get(key);
    };
    const result = await sendWithIdempotency(intent, send, {
      store: new MemoryIdempotencyKeyStore(),
      generateKey: () => 'fixed-key',
    });
    expect(result).toBe('payout-1');
    expect(created.size).toBe(1);
  });
});

describe('stable-cursor helpers (#469)', () => {
  it('preserves filters/cursors, dedupes insertions between pages, stops at bounds', async () => {
    // Server list grows between pages: id 3 is inserted at the front, so a
    // naive offset client would repeat a record; cursor + dedupe must not.
    const pages: Record<string, CursorPage<{ id: string }>> = {
      start: { items: [{ id: '1' }, { id: '2' }], nextCursor: 'c2' },
      c2: { items: [{ id: '2' }, { id: '3' }], nextCursor: 'c3' },
      c3: { items: [{ id: '4' }], nextCursor: null },
    };
    const seenFilters: unknown[] = [];
    const items = await collectCursorPages(
      async ({ cursor, filters }) => {
        seenFilters.push(filters);
        return pages[cursor ?? 'start'];
      },
      { filters: { status: 'SUCCESS' }, limit: 2 },
    );
    expect(items.map((i) => i.id)).toEqual(['1', '2', '3', '4']);
    expect(seenFilters).toEqual([
      { status: 'SUCCESS' },
      { status: 'SUCCESS' },
      { status: 'SUCCESS' },
    ]);
  });

  it('stops when the cursor does not advance and respects maxPages', async () => {
    let calls = 0;
    const stuck = await collectCursorPages(
      async () => {
        calls += 1;
        return { items: [{ id: String(calls) }], nextCursor: 'same' };
      },
      { filters: {}, maxPages: 50 },
    );
    expect(calls).toBeLessThanOrEqual(3);
    expect(stuck.length).toBe(calls);
  });
});

describe('bounded rate-limit metadata (#470)', () => {
  it('non-throttled response carries bounded headers without Retry-After', () => {
    const headers = rateLimitHeaders(
      boundRateLimitMetadata({ limit: 100, remaining: 97, resetAtEpochSeconds: 1_800_000_000 }),
    );
    expect(headers['X-RateLimit-Limit']).toBe('100');
    expect(headers['X-RateLimit-Remaining']).toBe('97');
    expect(headers['Retry-After']).toBeUndefined();
    const parsed = parseRateLimitHeaders(new Headers(headers));
    expect(parsed).toEqual({ limit: 100, remaining: 97, resetAt: 1_800_000_000 });
  });

  it('throttled response clamps values and includes bounded Retry-After', () => {
    const bounded = boundRateLimitMetadata({
      limit: 10_000_000,
      remaining: 999_999,
      resetAtEpochSeconds: 1_800_000_000,
      retryAfterSeconds: 999_999,
    });
    expect(bounded.limit).toBe(100_000);
    expect(bounded.remaining).toBeLessThanOrEqual(bounded.limit);
    expect(bounded.retryAfterSeconds).toBe(3600);
    const parsed = parseRateLimitHeaders(new Headers(rateLimitHeaders(bounded)));
    expect(parsed?.retryAfterSeconds).toBe(3600);
  });

  it('malformed headers parse to null', () => {
    expect(parseRateLimitHeaders(new Headers({ 'X-RateLimit-Limit': 'x' }))).toBeNull();
  });
});

describe('scoped credentials (#471)', () => {
  it('stores only a hash and verifies the issued secret once', () => {
    const { record, secret } = issueScopedCredential({
      ownerId: 'partner-synthetic',
      scopes: ['payouts:read'],
    });
    expect(JSON.stringify(record)).not.toContain(secret.split('.')[1]);
    const store = new ScopedCredentialStore();
    store.add(record);
    expect(store.verify(secret)?.id).toBe(record.id);
    expect(store.verify(`${record.prefix}.wrong-secret`)).toBeNull();
  });

  it('authorization matrix: credentials cannot exceed declared scopes', () => {
    for (const granted of API_SCOPES) {
      const { record } = issueScopedCredential({ ownerId: 'o', scopes: [granted] });
      for (const required of API_SCOPES) {
        expect(authorizeScope(record, required as ApiScope)).toBe(granted === required);
      }
    }
    expect(authorizeScope(null, 'payouts:read')).toBe(false);
  });

  it('revoked and expired credentials are refused', () => {
    const store = new ScopedCredentialStore();
    const { record, secret } = issueScopedCredential({
      ownerId: 'o',
      scopes: ['payouts:write'],
      expiresAt: 2_000,
      now: 1_000,
    });
    store.add(record);
    expect(store.verify(secret, 1_500)).not.toBeNull();
    expect(store.verify(secret, 2_000)).toBeNull(); // expired
    expect(authorizeScope(record, 'payouts:write', 2_500)).toBe(false);
    expect(store.revoke(record.prefix, 1_600)).toBe(true);
    expect(store.verify(secret, 1_700)).toBeNull(); // revoked
    expect(authorizeScope(record, 'payouts:write', 1_700)).toBe(false);
  });

  it('rejects empty or unknown scopes at issuance', () => {
    expect(() => issueScopedCredential({ ownerId: 'o', scopes: [] })).toThrow();
    expect(() =>
      issueScopedCredential({ ownerId: 'o', scopes: ['admin:all' as ApiScope] }),
    ).toThrow();
  });
});
