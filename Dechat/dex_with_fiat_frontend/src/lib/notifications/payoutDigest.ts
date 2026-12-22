import {
  shouldSuppressForQuietHours,
  validateNotificationPreferences,
  type NotificationPreferences,
} from './preferences';

/**
 * Periodic payout activity digest (#456).
 *
 * Privacy contract: a digest contains counts only. It never embeds
 * amounts, bank details, addresses or message bodies; details are
 * behind an authenticated, relative link.
 */

export type PayoutDigestStatus =
  | 'completed'
  | 'unresolved'
  | 'other';

export interface PayoutDigestRecord {
  id: string;
  /** Owner the record belongs to; only the requesting owner is included. */
  ownerId: string;
  status: string;
  updatedAt: string | number | Date;
  // Extra fields (amounts, bank details, ...) may exist on real records.
  // They are deliberately never read or copied into the digest.
  [key: string]: unknown;
}

export type DigestSuppressionReason =
  | 'not_opted_in'
  | 'unsubscribed'
  | 'quiet_hours'
  | 'invalid_preferences'
  | 'no_activity';

export interface PayoutDigest {
  /** 'ready' digests may be sent; 'suppressed' digests must not be. */
  state: 'ready' | 'suppressed';
  suppressionReason?: DigestSuppressionReason;
  windowStart: string;
  windowEnd: string;
  completedCount: number;
  unresolvedCount: number;
  /** Authenticated, relative details link (no sensitive query data). */
  detailsPath: string;
  subject: string;
  body: string;
}

const COMPLETED = new Set(['completed', 'paid', 'paid_out', 'succeeded', 'success']);
const UNRESOLVED = new Set([
  'pending',
  'processing',
  'under_review',
  'failed',
  'action_required',
  'needs_info',
]);

export const MAX_DIGEST_WINDOW_DAYS = 90;
export const MAX_DIGEST_RECORDS = 1000;

export function classifyPayoutStatus(status: string): PayoutDigestStatus {
  const normalized = status.trim().toLowerCase();
  if (COMPLETED.has(normalized)) return 'completed';
  if (UNRESOLVED.has(normalized)) return 'unresolved';
  return 'other';
}

export interface BuildPayoutDigestOptions {
  /** Authenticated user the digest is for. Only their records count. */
  ownerId: string;
  now?: Date;
  /** Bounded look-back window; clamped to 1..MAX_DIGEST_WINDOW_DAYS. */
  windowDays?: number;
  /** Relative, authenticated route. Absolute URLs are rejected. */
  detailsPath?: string;
  /**
   * When true, the digest is treated as urgent security communication and
   * bypasses quiet hours. Defaults to false.
   */
  urgentSecurity?: boolean;
}

export function buildPayoutDigest(
  records: readonly PayoutDigestRecord[],
  prefs: NotificationPreferences,
  options: BuildPayoutDigestOptions,
): PayoutDigest {
  const now = options.now ?? new Date();
  const requestedDays = options.windowDays ?? 7;
  const windowDays = Math.min(
    MAX_DIGEST_WINDOW_DAYS,
    Math.max(1, Math.floor(requestedDays) || 1),
  );
  const windowStart = new Date(now.getTime() - windowDays * 24 * 60 * 60 * 1000);
  const detailsPath =
    options.detailsPath && options.detailsPath.startsWith('/') &&
    !options.detailsPath.startsWith('//')
      ? options.detailsPath
      : '/payouts';

  const base = {
    windowStart: windowStart.toISOString(),
    windowEnd: now.toISOString(),
    completedCount: 0,
    unresolvedCount: 0,
    detailsPath,
    subject: 'Your payout activity digest',
    body: '',
  };

  const suppressed = (reason: DigestSuppressionReason): PayoutDigest => ({
    ...base,
    state: 'suppressed',
    suppressionReason: reason,
  });

  if (prefs.unsubscribed) return suppressed('unsubscribed');
  if (prefs.digestFrequency === 'off') return suppressed('not_opted_in');
  if (validateNotificationPreferences(prefs).length > 0) {
    return suppressed('invalid_preferences');
  }
  if (
    shouldSuppressForQuietHours(prefs.quietHours, now, {
      urgentSecurity: options.urgentSecurity,
    })
  ) {
    return suppressed('quiet_hours');
  }

  let completedCount = 0;
  let unresolvedCount = 0;
  for (const record of records.slice(0, MAX_DIGEST_RECORDS)) {
    if (record.ownerId !== options.ownerId) continue; // authorized records only
    const updatedAt = new Date(record.updatedAt).getTime();
    if (!Number.isFinite(updatedAt)) continue;
    if (updatedAt < windowStart.getTime() || updatedAt > now.getTime()) continue;
    const kind = classifyPayoutStatus(record.status);
    if (kind === 'completed') completedCount += 1;
    else if (kind === 'unresolved') unresolvedCount += 1;
  }

  if (completedCount === 0 && unresolvedCount === 0) {
    return suppressed('no_activity');
  }

  return {
    ...base,
    state: 'ready',
    completedCount,
    unresolvedCount,
    body:
      `In the last ${windowDays} day${windowDays === 1 ? '' : 's'}: ` +
      `${completedCount} payout${completedCount === 1 ? '' : 's'} completed, ` +
      `${unresolvedCount} still unresolved. ` +
      `Sign in to view details: ${detailsPath}`,
  };
}
