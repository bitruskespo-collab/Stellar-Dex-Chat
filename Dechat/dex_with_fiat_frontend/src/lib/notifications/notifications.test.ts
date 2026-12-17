import { describe, expect, it } from 'vitest';
import {
  normalizePayoutState,
  PAYOUT_NOTIFICATION_POLICY,
  resolveNotificationPolicy,
} from './policy';
import { NotificationHistoryStore } from './history';

describe('notification policy matrix (#462)', () => {
  it('covers every supported terminal and non-terminal state', () => {
    for (const state of [
      'initiated', 'pending', 'processing', 'success',
      'failed', 'reversed', 'cancelled', 'disputed',
    ] as const) {
      expect(PAYOUT_NOTIFICATION_POLICY[state].channels).toContain('in_app');
    }
    expect(PAYOUT_NOTIFICATION_POLICY.success.terminal).toBe(true);
    expect(PAYOUT_NOTIFICATION_POLICY.pending.terminal).toBe(false);
  });

  it('unknown provider statuses never produce a completion notice', () => {
    for (const raw of ['SOMETHING_NEW', '', null, undefined, 42]) {
      const policy = resolveNotificationPolicy(raw);
      expect(policy.state).toBe('unknown');
      expect(policy.completionNotice).toBe(false);
      expect(policy.channels).toEqual(['in_app']);
      expect(policy.headline).not.toMatch(/completed/i);
    }
  });

  it('normalizes provider aliases case-insensitively', () => {
    expect(normalizePayoutState('SUCCESS')).toBe('success');
    expect(normalizePayoutState(' settled ')).toBe('success');
    expect(normalizePayoutState('chargeback')).toBe('reversed');
  });

  it('preferences opt out of email/push but keep in-app history', () => {
    const policy = resolveNotificationPolicy('success', {
      email: false, push: false,
    });
    expect(policy.channels).toEqual(['in_app']);
    expect(policy.completionNotice).toBe(true);
  });
});

function append(store: NotificationHistoryStore, accountId: string, i: number) {
  return store.append({
    accountId, eventId: `evt-${i}`, payoutReference: `pay-${i}`,
    state: 'pending', headline: 'Payout pending', urgency: 'low',
    createdAt: 1_000 + i,
  });
}

describe('notification history (#460)', () => {
  it('deduplicates by event identity per account', () => {
    const store = new NotificationHistoryStore({ now: () => 5_000 });
    expect(append(store, 'a', 1).deduplicated).toBe(false);
    expect(append(store, 'a', 1).deduplicated).toBe(true);
    expect(store.list('a').records).toHaveLength(1);
    // Same event id under another account is a separate record.
    expect(append(store, 'b', 1).deduplicated).toBe(false);
  });

  it('paginates stably while new notifications arrive', () => {
    const store = new NotificationHistoryStore({ now: () => 5_000 });
    for (let i = 1; i <= 5; i++) append(store, 'a', i);
    const first = store.list('a', { limit: 2 });
    expect(first.records.map((r) => r.eventId)).toEqual(['evt-5', 'evt-4']);
    append(store, 'a', 6); // arrival mid-pagination
    const second = store.list('a', { limit: 2, cursor: first.nextCursor! });
    expect(second.records.map((r) => r.eventId)).toEqual(['evt-3', 'evt-2']);
    const third = store.list('a', { limit: 2, cursor: second.nextCursor! });
    expect(third.records.map((r) => r.eventId)).toEqual(['evt-1']);
    expect(third.nextCursor).toBeNull();
  });

  it('cannot be queried, marked, or deleted across accounts', () => {
    const store = new NotificationHistoryStore({ now: () => 5_000 });
    append(store, 'a', 1);
    expect(store.list('b').records).toHaveLength(0);
    expect(store.markRead('b', 'evt-1').status).toBe('not_found');
    expect(store.delete('b', 'evt-1')).toBe(false);
    expect(store.list('a').records).toHaveLength(1);
  });

  it('obeys retention by age and count, and supports deletion', () => {
    let now = 10_000;
    const store = new NotificationHistoryStore({
      maxRecords: 3, retentionMs: 1_000, now: () => now,
    });
    for (let i = 1; i <= 5; i++) append(store, 'a', i);
    expect(store.list('a').records.map((r) => r.eventId)).toEqual([
      'evt-5', 'evt-4', 'evt-3',
    ]);
    expect(store.delete('a', 'evt-5')).toBe(true);
    now = 100_000; // everything expires on next write
    append(store, 'a', 9);
    expect(store.list('a').records.map((r) => r.eventId)).toEqual(['evt-9']);
  });
});

describe('read-state synchronization (#461)', () => {
  it('mark-read is idempotent and version-checked', () => {
    const store = new NotificationHistoryStore({ now: () => 5_000 });
    const { record } = append(store, 'a', 1);
    // Stale version from a concurrent tab conflicts instead of overwriting.
    expect(store.markRead('a', 'evt-1', record.version + 5).status)
      .toBe('conflict');
    expect(store.markRead('a', 'evt-1', record.version).status).toBe('updated');
    expect(store.markRead('a', 'evt-1').status).toBe('already_read');
    expect(store.list('a').unreadCount).toBe(0);
  });

  it('simultaneous reads converge to a single version bump', () => {
    const store = new NotificationHistoryStore({ now: () => 5_000 });
    append(store, 'a', 1);
    const results = [
      store.markRead('a', 'evt-1', 1),
      store.markRead('a', 'evt-1', 1),
    ];
    expect(results.filter((r) => r.status === 'updated')).toHaveLength(1);
    expect(store.list('a').records[0].version).toBe(2);
  });

  it('arrival during mark-all-read stays unread', () => {
    const store = new NotificationHistoryStore({ now: () => 5_000 });
    append(store, 'a', 1);
    append(store, 'a', 2);
    const snapshot = store.snapshotSeq('a');
    append(store, 'a', 3); // arrives while mark-all is in flight
    expect(store.markAllRead('a', snapshot).updated).toBe(2);
    expect(store.markAllRead('a', snapshot).updated).toBe(0); // idempotent
    const page = store.list('a');
    expect(page.unreadCount).toBe(1);
    expect(page.records[0].eventId).toBe('evt-3');
    expect(page.records[0].read).toBe(false);
  });
});
