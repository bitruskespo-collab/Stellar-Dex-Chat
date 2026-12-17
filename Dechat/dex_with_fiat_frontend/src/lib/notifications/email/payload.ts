/**
 * Privacy-minimized notification payloads (#452).
 *
 * Email and push are unauthenticated channels: anyone with access to the
 * inbox or lock screen can read them. Payloads therefore carry only the
 * minimum needed to prompt a safe return to the authenticated application —
 * a generic status label and a deep link. Payout amounts, bank account
 * identifiers, and provider references are excluded unless a documented
 * privacy decision explicitly approves a specific field.
 */

export type NotificationCategory =
  | 'payout_status'
  | 'payout_receipt'
  | 'security_alert'
  | 'product_update';

/** Categories that are mandatory security communication (see unsubscribe). */
export const MANDATORY_CATEGORIES: ReadonlySet<NotificationCategory> =
  new Set(['security_alert']);

export type SensitiveField = 'amount' | 'bankAccountId' | 'providerReference';

/**
 * A recorded privacy decision approving specific sensitive fields for a
 * category. Without one, no sensitive field may leave the application.
 */
export interface PrivacyDecision {
  /** Reference to the documented decision (e.g. ADR / ticket id). */
  reference: string;
  approvedFields: readonly SensitiveField[];
  approvedBy: string;
  approvedAt: string; // ISO timestamp
}

export interface NotificationSourceEvent {
  category: NotificationCategory;
  /** Generic, non-sensitive status, e.g. "completed", "action required". */
  statusLabel: string;
  /** In-app deep link path, e.g. "/payouts". Must be a relative path. */
  actionPath: string;
  // Sensitive fields that must NOT be copied into the payload by default.
  amount?: string;
  bankAccountId?: string;
  providerReference?: string;
}

export interface NotificationPayload {
  category: NotificationCategory;
  subject: string;
  body: string;
  actionPath: string;
  /** Only present when a privacy decision approved the field. */
  disclosed?: Partial<Record<SensitiveField, string>>;
}

const SUBJECTS: Record<NotificationCategory, string> = {
  payout_status: 'Update on your payout',
  payout_receipt: 'Your payout receipt is ready',
  security_alert: 'Security alert for your account',
  product_update: 'What is new',
};

function assertRelativePath(path: string): void {
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('://')) {
    throw new Error('actionPath must be a relative in-app path');
  }
}

export function buildNotificationPayload(
  event: NotificationSourceEvent,
  privacyDecision?: PrivacyDecision,
): NotificationPayload {
  assertRelativePath(event.actionPath);
  const payload: NotificationPayload = {
    category: event.category,
    subject: SUBJECTS[event.category],
    body:
      `There is an update for you: ${event.statusLabel}. ` +
      'Sign in to the app to view the details securely.',
    actionPath: event.actionPath,
  };

  if (privacyDecision) {
    if (!privacyDecision.reference || !privacyDecision.approvedBy) {
      throw new Error(
        'A privacy decision must cite its reference and approver',
      );
    }
    const disclosed: Partial<Record<SensitiveField, string>> = {};
    for (const field of privacyDecision.approvedFields) {
      const value = event[field];
      if (value !== undefined) disclosed[field] = value;
    }
    if (Object.keys(disclosed).length > 0) payload.disclosed = disclosed;
  }

  assertPayloadMinimized(payload, event, privacyDecision);
  return payload;
}

/**
 * Defence-in-depth assertion: no sensitive source value may appear anywhere
 * in the serialized payload unless a privacy decision approved that field.
 */
export function assertPayloadMinimized(
  payload: NotificationPayload,
  source: NotificationSourceEvent,
  privacyDecision?: PrivacyDecision,
): void {
  const serialized = JSON.stringify(payload);
  const fields: SensitiveField[] = [
    'amount',
    'bankAccountId',
    'providerReference',
  ];
  for (const field of fields) {
    const value = source[field];
    if (!value) continue;
    const approved = privacyDecision?.approvedFields.includes(field);
    if (!approved && serialized.includes(value)) {
      throw new Error(
        `Notification payload leaks sensitive field "${field}" without a documented privacy decision`,
      );
    }
  }
}
