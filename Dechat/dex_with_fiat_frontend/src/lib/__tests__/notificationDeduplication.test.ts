import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildNotificationDedupeKey,
  deduplicateNotification,
  NotificationDeduplicationStore,
} from '../notificationDeduplication';

// ---------------------------------------------------------------------------
// 1. Lifecycle
// ---------------------------------------------------------------------------
describe('buildNotificationDedupeKey', () => {
  it('returns the expected pipe-separated format', () => {
    const key = buildNotificationDedupeKey('REF-001', 'payout_success');
    expect(key).toBe('REF-001|payout_success');
  });

  it('produces the same key for the same inputs regardless of call order', () => {
    const a = buildNotificationDedupeKey('REF-XYZ', 'payout_fail');
    const b = buildNotificationDedupeKey('REF-XYZ', 'payout_fail');
    expect(a).toBe(b);
  });
});

describe('NotificationDeduplicationStore — lifecycle', () => {
  let store: NotificationDeduplicationStore;

  beforeEach(() => {
    store = new NotificationDeduplicationStore();
  });

  it('reports false for a key that has never been recorded', () => {
    expect(store.has('REF-001|payout_success')).toBe(false);
  });

  it('reports true after recording a key', () => {
    store.record('REF-001|payout_success');
    expect(store.has('REF-001|payout_success')).toBe(true);
  });

  it('clear() removes all entries', () => {
    store.record('REF-001|payout_success');
    store.record('REF-002|payout_fail');
    store.clear();
    expect(store.has('REF-001|payout_success')).toBe(false);
    expect(store.has('REF-002|payout_fail')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 2. Deduplication
// ---------------------------------------------------------------------------
describe('deduplicateNotification', () => {
  let store: NotificationDeduplicationStore;

  beforeEach(() => {
    store = new NotificationDeduplicationStore();
  });

  it('calls the handler on first delivery and returns delivered: true', () => {
    const handler = vi.fn(() => 'result-value');
    const outcome = deduplicateNotification(store, 'REF-001|payout_success', handler);

    expect(handler).toHaveBeenCalledOnce();
    expect(outcome).toEqual({ delivered: true, result: 'result-value' });
  });

  it('suppresses the handler on the second call and returns delivered: false', () => {
    const handler = vi.fn(() => 'result-value');
    const key = 'REF-001|payout_success';

    deduplicateNotification(store, key, handler);
    const second = deduplicateNotification(store, key, handler);

    expect(handler).toHaveBeenCalledOnce();
    expect(second).toEqual({ delivered: false });
  });
});

// ---------------------------------------------------------------------------
// 3. Channel independence
// ---------------------------------------------------------------------------
describe('channel independence', () => {
  it('suppresses a second delivery when both channels use the same key', () => {
    const store = new NotificationDeduplicationStore();
    const key = buildNotificationDedupeKey('REF-CH', 'payout_success');

    // Simulate in-app channel
    const inAppHandler = vi.fn();
    deduplicateNotification(store, key, inAppHandler);

    // Simulate push-webhook channel — same key, should be suppressed
    const pushHandler = vi.fn();
    deduplicateNotification(store, key, pushHandler);

    expect(inAppHandler).toHaveBeenCalledOnce();
    expect(pushHandler).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// 4. Distinct updates remain separate
// ---------------------------------------------------------------------------
describe('distinct updates remain separate', () => {
  it('delivers payout_success and payout_fail independently for the same reference', () => {
    const store = new NotificationDeduplicationStore();
    const ref = 'REF-MULTI';

    const successHandler = vi.fn();
    const failHandler = vi.fn();

    deduplicateNotification(store, buildNotificationDedupeKey(ref, 'payout_success'), successHandler);
    deduplicateNotification(store, buildNotificationDedupeKey(ref, 'payout_fail'), failHandler);

    expect(successHandler).toHaveBeenCalledOnce();
    expect(failHandler).toHaveBeenCalledOnce();
  });

  it('different payout references with the same event type are delivered separately', () => {
    const store = new NotificationDeduplicationStore();
    const handler1 = vi.fn();
    const handler2 = vi.fn();

    deduplicateNotification(store, buildNotificationDedupeKey('REF-A', 'payout_success'), handler1);
    deduplicateNotification(store, buildNotificationDedupeKey('REF-B', 'payout_success'), handler2);

    expect(handler1).toHaveBeenCalledOnce();
    expect(handler2).toHaveBeenCalledOnce();
  });
});

// ---------------------------------------------------------------------------
// 5. Concurrency and replay (synchronous simulation)
// ---------------------------------------------------------------------------
describe('concurrency and replay', () => {
  it('results in exactly one delivery when the same key is submitted multiple times', () => {
    const store = new NotificationDeduplicationStore();
    const key = buildNotificationDedupeKey('REF-CONC', 'payout_success');
    const handler = vi.fn(() => 'ok');

    // Simulate 8 concurrent (but synchronous) calls
    const results = Array.from({ length: 8 }, () =>
      deduplicateNotification(store, key, handler),
    );

    const delivered = results.filter((r) => r.delivered);
    const suppressed = results.filter((r) => !r.delivered);

    expect(handler).toHaveBeenCalledOnce();
    expect(delivered).toHaveLength(1);
    expect(suppressed).toHaveLength(7);
  });

  it('allows replay after clear()', () => {
    const store = new NotificationDeduplicationStore();
    const key = buildNotificationDedupeKey('REF-REPLAY', 'payout_success');
    const handler = vi.fn();

    deduplicateNotification(store, key, handler);
    expect(handler).toHaveBeenCalledOnce();

    store.clear();

    deduplicateNotification(store, key, handler);
    expect(handler).toHaveBeenCalledTimes(2);
  });
});

// ---------------------------------------------------------------------------
// 6. Retention / prune
// ---------------------------------------------------------------------------
describe('prune', () => {
  it('removes entries older than retentionMs', () => {
    const retentionMs = 1_000; // 1 second for test
    const store = new NotificationDeduplicationStore({ retentionMs });
    const key = buildNotificationDedupeKey('REF-PRUNE', 'payout_success');

    const deliveredAt = 1_000_000;
    store.record(key, deliveredAt);
    expect(store.has(key)).toBe(true);

    // Prune at a point just past the retention window
    store.prune(deliveredAt + retentionMs + 1);
    expect(store.has(key)).toBe(false);
  });

  it('keeps entries that are still within the retention window', () => {
    const retentionMs = 1_000;
    const store = new NotificationDeduplicationStore({ retentionMs });
    const key = buildNotificationDedupeKey('REF-KEEP', 'payout_success');

    const deliveredAt = 1_000_000;
    store.record(key, deliveredAt);

    // Prune at a point still inside the retention window
    store.prune(deliveredAt + retentionMs - 1);
    expect(store.has(key)).toBe(true);
  });

  it('allows re-delivery after a pruned entry', () => {
    const retentionMs = 500;
    const store = new NotificationDeduplicationStore({ retentionMs });
    const key = buildNotificationDedupeKey('REF-REVIVE', 'payout_success');

    const deliveredAt = 2_000_000;
    store.record(key, deliveredAt);

    store.prune(deliveredAt + retentionMs + 1);
    expect(store.has(key)).toBe(false);

    const handler = vi.fn();
    deduplicateNotification(store, key, handler);
    expect(handler).toHaveBeenCalledOnce();
  });
});

// ---------------------------------------------------------------------------
// 7. Privacy — key contains only reference and event type
// ---------------------------------------------------------------------------
describe('key privacy', () => {
  it('key built from a reference and event type contains exactly those two parts', () => {
    const payoutReference = 'PAY-9876';
    const eventType = 'payout_success';
    const key = buildNotificationDedupeKey(payoutReference, eventType);

    const parts = key.split('|');
    expect(parts).toHaveLength(2);
    expect(parts[0]).toBe(payoutReference);
    expect(parts[1]).toBe(eventType);
  });

  it('does not embed amounts, account numbers, or other sensitive detail', () => {
    const key = buildNotificationDedupeKey('REF-PRIV', 'payout_success');
    // The key must not contain values beyond the two explicit inputs
    expect(key).not.toContain('amount');
    expect(key).not.toContain('account');
    expect(key).not.toContain('1000');
    expect(key).not.toContain('USD');
  });
});

// ---------------------------------------------------------------------------
// 8. Failure isolation — deliver() throws → key is NOT recorded
// ---------------------------------------------------------------------------
describe('failure isolation', () => {
  it('does not record the key when deliver() throws', () => {
    const store = new NotificationDeduplicationStore();
    const key = buildNotificationDedupeKey('REF-FAIL', 'payout_success');

    const failingHandler = vi.fn(() => {
      throw new Error('transient delivery failure');
    });

    expect(() => deduplicateNotification(store, key, failingHandler)).toThrow(
      'transient delivery failure',
    );

    // Key must not be recorded so a retry can succeed
    expect(store.has(key)).toBe(false);
  });

  it('allows a successful retry after a failed delivery', () => {
    const store = new NotificationDeduplicationStore();
    const key = buildNotificationDedupeKey('REF-RETRY', 'payout_success');

    let attempt = 0;
    const handler = vi.fn(() => {
      attempt += 1;
      if (attempt === 1) throw new Error('first attempt fails');
      return 'recovered';
    });

    // First attempt: throw
    expect(() => deduplicateNotification(store, key, handler)).toThrow();
    expect(store.has(key)).toBe(false);

    // Second attempt: should succeed because the key was never committed
    const outcome = deduplicateNotification(store, key, handler);
    expect(outcome).toEqual({ delivered: true, result: 'recovered' });
    expect(store.has(key)).toBe(true);
  });
});
