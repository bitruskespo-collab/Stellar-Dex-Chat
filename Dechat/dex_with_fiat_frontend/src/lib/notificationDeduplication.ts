/**
 * notificationDeduplication.ts
 *
 * Provides a stable, channel-independent event identity for payout
 * notifications so that the same payout state transition delivered by
 * multiple channels (in-app, push webhook, polling) results in exactly one
 * notification in the user's notification centre.
 *
 * Key format: `${payoutReference}|${eventType}`
 *
 * The channel name is intentionally excluded so that two channels delivering
 * the same event share the same key and the second delivery is suppressed.
 */

const DEFAULT_RETENTION_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface DedupeEntry {
  deliveredAt: number;
}

export interface NotificationDeduplicationStoreConfig {
  retentionMs?: number;
}

/**
 * Lightweight in-process store that tracks which notification event keys have
 * already been delivered.  Backed by a plain Map so it is synchronous and
 * has no I/O dependencies, making it safe to use on both client and server.
 */
export class NotificationDeduplicationStore {
  private store: Map<string, DedupeEntry> = new Map();
  private retentionMs: number;

  constructor(config?: NotificationDeduplicationStoreConfig) {
    this.retentionMs = config?.retentionMs ?? DEFAULT_RETENTION_MS;
  }

  /** Returns true if this key has already been delivered. */
  has(key: string): boolean {
    return this.store.has(key);
  }

  /**
   * Marks the key as delivered.
   * @param key         The dedup key (see `buildNotificationDedupeKey`).
   * @param deliveredAt Optional epoch-ms timestamp; defaults to `Date.now()`.
   */
  record(key: string, deliveredAt?: number): void {
    this.store.set(key, { deliveredAt: deliveredAt ?? Date.now() });
  }

  /**
   * Removes entries whose `deliveredAt` timestamp is older than `retentionMs`.
   * Call periodically to prevent unbounded growth during long sessions.
   *
   * @param now Optional epoch-ms reference point; defaults to `Date.now()`.
   */
  prune(now?: number): void {
    const reference = now ?? Date.now();
    for (const [key, entry] of this.store.entries()) {
      if (reference - entry.deliveredAt > this.retentionMs) {
        this.store.delete(key);
      }
    }
  }

  /** Removes all entries.  Intended for use in tests only. */
  clear(): void {
    this.store.clear();
  }
}

/**
 * Builds a stable, channel-independent deduplication key for a payout
 * notification.
 *
 * The key encodes only the payout reference and the event type.  The
 * delivery channel is deliberately excluded so that the same payout state
 * transition delivered by polling, push webhook, or in-app all map to the
 * same key.
 *
 * The key intentionally does not include amounts, account numbers, or other
 * sensitive detail — only the opaque reference and the event-type label.
 */
export function buildNotificationDedupeKey(
  payoutReference: string,
  eventType: string,
): string {
  return `${payoutReference}|${eventType}`;
}

/**
 * Delivers a notification exactly once per unique key.
 *
 * - If `store.has(key)` is true the call is a duplicate: `deliver` is not
 *   invoked and `{ delivered: false }` is returned.
 * - If `deliver()` throws the key is NOT recorded so a subsequent retry can
 *   succeed.  The error is re-thrown to the caller.
 *
 * @param store   The deduplication store to consult and update.
 * @param key     Stable event identity key (from `buildNotificationDedupeKey`).
 * @param deliver Callback that performs the actual notification delivery.
 * @returns       `{ delivered: true, result }` on first delivery,
 *                `{ delivered: false }` when suppressed as a duplicate.
 */
export function deduplicateNotification<T>(
  store: NotificationDeduplicationStore,
  key: string,
  deliver: () => T,
): { delivered: boolean; result?: T } {
  if (store.has(key)) {
    return { delivered: false };
  }

  // Call deliver() BEFORE recording so that a thrown error leaves the key
  // unrecorded, allowing a future retry to succeed.
  const result = deliver();
  store.record(key);
  return { delivered: true, result };
}

/** Singleton store shared across all delivery channels in the same process. */
export const notificationDedupeStore = new NotificationDeduplicationStore();
