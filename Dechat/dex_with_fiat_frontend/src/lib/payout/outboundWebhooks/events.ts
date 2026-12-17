import { createHash } from 'node:crypto';
import type { PayoutStatus } from '../payoutLifecycle';

/** Current outbound webhook payload schema version (#472). */
export const OUTBOUND_WEBHOOK_SCHEMA_VERSION = '1' as const;

export const PAYOUT_WEBHOOK_EVENT_TYPES = [
  'payout.initiated',
  'payout.pending',
  'payout.succeeded',
  'payout.failed',
  'payout.reversed',
  'payout.cancelled',
] as const;

export type PayoutWebhookEventType =
  (typeof PAYOUT_WEBHOOK_EVENT_TYPES)[number];

const STATUS_TO_EVENT_TYPE: Record<PayoutStatus, PayoutWebhookEventType> = {
  initiated: 'payout.initiated',
  pending: 'payout.pending',
  success: 'payout.succeeded',
  failed: 'payout.failed',
  reversed: 'payout.reversed',
  cancelled: 'payout.cancelled',
};

export function payoutWebhookEventType(
  status: PayoutStatus,
): PayoutWebhookEventType {
  return STATUS_TO_EVENT_TYPE[status];
}

/**
 * Allow-listed payout fields that may leave the platform. Beneficiary names,
 * bank identifiers, provider references, and secrets are deliberately absent:
 * the payload is built field-by-field here, never by spreading a payout
 * record, so new internal fields cannot leak into deliveries (#472).
 */
export interface PayoutLifecycleChange {
  workspaceId: string;
  payoutReference: string;
  previousStatus: PayoutStatus | 'none';
  status: PayoutStatus;
  occurredAt: string;
  /** Monotonic per-payout transition sequence, when available. */
  sequence?: number;
  amountMinor?: number;
  currency?: string;
}

export interface PayoutWebhookEvent {
  /** Stable across retries and duplicate publishes of the same transition. */
  id: string;
  type: PayoutWebhookEventType;
  schemaVersion: typeof OUTBOUND_WEBHOOK_SCHEMA_VERSION;
  createdAt: string;
  workspaceId: string;
  data: {
    payoutReference: string;
    previousStatus: PayoutStatus | 'none';
    status: PayoutStatus;
    sequence?: number;
    amountMinor?: number;
    currency?: string;
  };
}

/**
 * Deterministic event ID: re-publishing the same normalized transition (for
 * example after a worker restart) yields the same ID, so subscribers can
 * deduplicate at-least-once deliveries (#472, #473).
 */
export function stablePayoutEventId(change: PayoutLifecycleChange): string {
  const fingerprint = [
    change.workspaceId,
    change.payoutReference,
    change.previousStatus,
    change.status,
    change.sequence ?? '',
    change.occurredAt,
  ].join('|');
  return `evt_${createHash('sha256').update(fingerprint).digest('hex').slice(0, 32)}`;
}

export function buildPayoutWebhookEvent(
  change: PayoutLifecycleChange,
): PayoutWebhookEvent {
  if (!change.workspaceId.trim()) throw new Error('workspaceId is required');
  if (!change.payoutReference.trim()) {
    throw new Error('payoutReference is required');
  }
  if (Number.isNaN(Date.parse(change.occurredAt))) {
    throw new Error('occurredAt must be an ISO-8601 timestamp');
  }
  const data: PayoutWebhookEvent['data'] = {
    payoutReference: change.payoutReference,
    previousStatus: change.previousStatus,
    status: change.status,
  };
  if (change.sequence !== undefined) data.sequence = change.sequence;
  if (change.amountMinor !== undefined) data.amountMinor = change.amountMinor;
  if (change.currency !== undefined) data.currency = change.currency;
  return {
    id: stablePayoutEventId(change),
    type: payoutWebhookEventType(change.status),
    schemaVersion: OUTBOUND_WEBHOOK_SCHEMA_VERSION,
    createdAt: change.occurredAt,
    workspaceId: change.workspaceId,
    data,
  };
}

/** The exact bytes transmitted (and signed) for an event. */
export function serializePayoutWebhookEvent(
  event: PayoutWebhookEvent,
): string {
  return JSON.stringify(event);
}
