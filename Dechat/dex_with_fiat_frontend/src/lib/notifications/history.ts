/**
 * Account-scoped notification history (#460) with conflict-safe read state
 * (#461).
 *
 * Records are deduplicated by event identity per account, bounded by a
 * retention policy (age and count), and paginated with a stable cursor so
 * new arrivals never shift pages already being read. Every operation is
 * scoped by accountId: a record can never be read, marked, or deleted from
 * another account.
 *
 * Read-state updates are idempotent and versioned: each record carries a
 * monotonically increasing `version`; marking read with a stale
 * `expectedVersion` is a no-op conflict result rather than an overwrite, so
 * concurrent tabs/devices converge. Mark-all-read only affects records that
 * existed at the caller's snapshot sequence, so a notification arriving
 * mid-operation stays unread.
 */

import type { NormalizedPayoutState, NotificationUrgency } from './policy';

export interface NotificationRecord {
  /** Stable event identity, unique per account (deduplication key). */
  eventId: string;
  accountId: string;
  payoutReference: string;
  state: NormalizedPayoutState;
  headline: string;
  urgency: NotificationUrgency;
  createdAt: number;
  /** Per-account insertion sequence; defines stable ordering. */
  seq: number;
  read: boolean;
  readAt: number | null;
  /** Optimistic-concurrency version, incremented on every mutation. */
  version: number;
}

export interface NotificationHistoryOptions {
  /** Maximum records kept per account. Default 200. */
  maxRecords?: number;
  /** Records older than this are pruned on write. Default 90 days. */
  retentionMs?: number;
  now?: () => number;
}

export interface HistoryPage {
  records: NotificationRecord[];
  /** Opaque cursor for the next page, or null when exhausted. */
  nextCursor: string | null;
  unreadCount: number;
}

export type MarkReadResult =
  | { status: 'updated'; record: NotificationRecord }
  | { status: 'already_read'; record: NotificationRecord }
  | { status: 'conflict'; record: NotificationRecord }
  | { status: 'not_found' };

const DEFAULT_MAX_RECORDS = 200;
const DEFAULT_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

function encodeCursor(seq: number): string {
  return Buffer.from(JSON.stringify({ seq }), 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): number | null {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    return typeof parsed.seq === 'number' ? parsed.seq : null;
  } catch {
    return null;
  }
}

/**
 * In-memory reference implementation of the history store. A persistent
 * adapter only needs to preserve these semantics: unique
 * (accountId, eventId), ordering by seq, and version-checked updates.
 */
export class NotificationHistoryStore {
  private readonly byAccount = new Map<string, Map<string, NotificationRecord>>();
  private readonly seqByAccount = new Map<string, number>();
  private readonly maxRecords: number;
  private readonly retentionMs: number;
  private readonly now: () => number;

  constructor(options: NotificationHistoryOptions = {}) {
    this.maxRecords = options.maxRecords ?? DEFAULT_MAX_RECORDS;
    this.retentionMs = options.retentionMs ?? DEFAULT_RETENTION_MS;
    this.now = options.now ?? Date.now;
  }

  private account(accountId: string): Map<string, NotificationRecord> {
    let records = this.byAccount.get(accountId);
    if (!records) {
      records = new Map();
      this.byAccount.set(accountId, records);
    }
    return records;
  }

  /**
   * Insert a notification. Re-delivery of the same eventId for the same
   * account returns the existing record unchanged (deduplicated).
   */
  append(input: {
    accountId: string;
    eventId: string;
    payoutReference: string;
    state: NormalizedPayoutState;
    headline: string;
    urgency: NotificationUrgency;
    createdAt?: number;
  }): { record: NotificationRecord; deduplicated: boolean } {
    const records = this.account(input.accountId);
    const existing = records.get(input.eventId);
    if (existing) return { record: existing, deduplicated: true };

    const seq = (this.seqByAccount.get(input.accountId) ?? 0) + 1;
    this.seqByAccount.set(input.accountId, seq);
    const record: NotificationRecord = {
      eventId: input.eventId,
      accountId: input.accountId,
      payoutReference: input.payoutReference,
      state: input.state,
      headline: input.headline,
      urgency: input.urgency,
      createdAt: input.createdAt ?? this.now(),
      seq,
      read: false,
      readAt: null,
      version: 1,
    };
    records.set(record.eventId, record);
    this.prune(input.accountId);
    return { record, deduplicated: false };
  }

  /** Apply retention: drop expired records, then oldest beyond the cap. */
  private prune(accountId: string): void {
    const records = this.account(accountId);
    const cutoff = this.now() - this.retentionMs;
    for (const record of [...records.values()]) {
      if (record.createdAt < cutoff) records.delete(record.eventId);
    }
    if (records.size > this.maxRecords) {
      const sorted = [...records.values()].sort((a, b) => a.seq - b.seq);
      for (const record of sorted.slice(0, records.size - this.maxRecords)) {
        records.delete(record.eventId);
      }
    }
  }

  /**
   * Newest-first page. The cursor pins the sequence boundary, so records
   * arriving between pages never duplicate or skip entries.
   */
  list(
    accountId: string,
    options: { limit?: number; cursor?: string } = {},
  ): HistoryPage {
    const limit = Math.min(Math.max(options.limit ?? 20, 1), 100);
    const beforeSeq = options.cursor ? decodeCursor(options.cursor) : null;
    const all = [...this.account(accountId).values()].sort(
      (a, b) => b.seq - a.seq,
    );
    const eligible =
      beforeSeq === null ? all : all.filter((r) => r.seq < beforeSeq);
    const page = eligible.slice(0, limit);
    return {
      records: page,
      nextCursor:
        eligible.length > limit && page.length > 0
          ? encodeCursor(page[page.length - 1].seq)
          : null,
      unreadCount: all.filter((r) => !r.read).length,
    };
  }

  /** Current sequence high-water mark, for mark-all snapshots. */
  snapshotSeq(accountId: string): number {
    return this.seqByAccount.get(accountId) ?? 0;
  }

  /**
   * Idempotent, version-checked mark-read. A stale expectedVersion returns
   * `conflict` with the current record instead of overwriting a concurrent
   * update. Read state never changes the underlying payout status.
   */
  markRead(
    accountId: string,
    eventId: string,
    expectedVersion?: number,
  ): MarkReadResult {
    const record = this.account(accountId).get(eventId);
    if (!record) return { status: 'not_found' };
    if (record.read) return { status: 'already_read', record };
    if (expectedVersion !== undefined && expectedVersion !== record.version) {
      return { status: 'conflict', record };
    }
    record.read = true;
    record.readAt = this.now();
    record.version += 1;
    return { status: 'updated', record };
  }

  /**
   * Mark everything read up to a snapshot sequence (defaults to now).
   * Notifications arriving after the snapshot remain unread. Repeating the
   * call is a no-op.
   */
  markAllRead(
    accountId: string,
    upToSeq: number = this.snapshotSeq(accountId),
  ): { updated: number } {
    let updated = 0;
    for (const record of this.account(accountId).values()) {
      if (!record.read && record.seq <= upToSeq) {
        record.read = true;
        record.readAt = this.now();
        record.version += 1;
        updated += 1;
      }
    }
    return { updated };
  }

  /** Delete one record. Account-scoped; returns false when absent. */
  delete(accountId: string, eventId: string): boolean {
    return this.account(accountId).delete(eventId);
  }
}
