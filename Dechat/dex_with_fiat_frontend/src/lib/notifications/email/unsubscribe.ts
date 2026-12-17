import 'server-only';
import { generateOpaqueToken, hashToken } from './tokens';
import {
  MANDATORY_CATEGORIES,
  type NotificationCategory,
} from './payload';

/**
 * One-click unsubscribe for optional email notifications (#455).
 *
 * Tokens are opaque, single-purpose (scoped to one account + one optional
 * category), revocable, and stored hashed. Applying an unsubscribe is
 * idempotent, so mail-client prefetch/replay of the one-click POST is
 * harmless. Mandatory security communication can never be unsubscribed.
 */

interface UnsubscribeRecord {
  accountId: string;
  category: NotificationCategory;
  revoked: boolean;
}

export type UnsubscribeResult =
  | { ok: true; accountId: string; category: NotificationCategory; alreadyUnsubscribed: boolean }
  | { ok: false; reason: 'unknown_token' | 'revoked' | 'mandatory_category' };

export class UnsubscribeService {
  private readonly records = new Map<string, UnsubscribeRecord>();
  /** `${accountId}:${category}` -> opted out */
  private readonly optedOut = new Set<string>();

  /**
   * Mint a token for the List-Unsubscribe URL of one optional category.
   * Throws for mandatory categories so such mail never carries the header.
   */
  issue(accountId: string, category: NotificationCategory): string {
    if (MANDATORY_CATEGORIES.has(category)) {
      throw new Error(
        `Category "${category}" is mandatory security communication and cannot be unsubscribed`,
      );
    }
    const token = generateOpaqueToken();
    this.records.set(hashToken(token), { accountId, category, revoked: false });
    return token;
  }

  /** Revoke every outstanding token for an account (e.g. on compromise). */
  revokeAll(accountId: string): void {
    for (const record of this.records.values()) {
      if (record.accountId === accountId) record.revoked = true;
    }
  }

  /**
   * Apply a one-click unsubscribe (RFC 8058 POST). Idempotent: repeated
   * application succeeds and reports `alreadyUnsubscribed`.
   */
  apply(token: string): UnsubscribeResult {
    const record = this.records.get(hashToken(token));
    if (!record) return { ok: false, reason: 'unknown_token' };
    if (record.revoked) return { ok: false, reason: 'revoked' };
    if (MANDATORY_CATEGORIES.has(record.category)) {
      return { ok: false, reason: 'mandatory_category' };
    }
    const key = `${record.accountId}:${record.category}`;
    const alreadyUnsubscribed = this.optedOut.has(key);
    this.optedOut.add(key);
    return {
      ok: true,
      accountId: record.accountId,
      category: record.category,
      alreadyUnsubscribed,
    };
  }

  /** Re-subscribe from account settings; also idempotent. */
  resubscribe(accountId: string, category: NotificationCategory): void {
    this.optedOut.delete(`${accountId}:${category}`);
  }

  isOptedOut(accountId: string, category: NotificationCategory): boolean {
    if (MANDATORY_CATEGORIES.has(category)) return false;
    return this.optedOut.has(`${accountId}:${category}`);
  }

  /**
   * RFC 2369 / RFC 8058 headers for an optional-category email. Mandatory
   * categories get no unsubscribe headers.
   */
  headersFor(
    accountId: string,
    category: NotificationCategory,
    unsubscribeUrlForToken: (token: string) => string,
  ): Record<string, string> {
    if (MANDATORY_CATEGORIES.has(category)) return {};
    const token = this.issue(accountId, category);
    return {
      'List-Unsubscribe': `<${unsubscribeUrlForToken(token)}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    };
  }
}
