import type { PayoutWebhookEvent, PayoutWebhookEventType } from './events';
import { serializePayoutWebhookEvent } from './events';
import type { EndpointChallenge } from './endpointVerification';
import type { WebhookSigningKey } from './signing';
import { signWebhookBody } from './signing';

/**
 * Durable at-least-once delivery (#473).
 *
 * Publishing only writes to the outbox store — payout processing never waits
 * on a subscriber. A worker delivers due records, retrying with bounded
 * exponential backoff until the endpoint acknowledges with 2xx or the
 * terminal policy (max attempts, or a non-retryable 4xx) dead-letters the
 * delivery. The exact body bytes and event ID are persisted with the record,
 * so retries after a restart are duplicates subscribers can deduplicate,
 * never new events. Production deployments back `OutboundWebhookStore` with
 * the database; the in-memory implementation supports snapshot/restore so
 * restart behaviour is testable offline.
 */

export type SubscriptionStatus = 'pending_verification' | 'active' | 'disabled';

export interface WebhookSubscription {
  id: string;
  workspaceId: string;
  url: string;
  eventTypes: PayoutWebhookEventType[];
  status: SubscriptionStatus;
  signingKeys: WebhookSigningKey[];
  createdAt: number;
  verifiedAt?: number;
}

export type DeliveryStatus = 'pending' | 'delivered' | 'dead_letter';

export interface WebhookDelivery {
  /** `${subscriptionId}:${eventId}` — enqueue is idempotent per pair. */
  id: string;
  subscriptionId: string;
  workspaceId: string;
  eventId: string;
  eventType: PayoutWebhookEventType;
  url: string;
  /** Exact transmitted bytes, identical on every attempt. */
  body: string;
  status: DeliveryStatus;
  attempts: number;
  nextAttemptAt: number;
  createdAt: number;
  lastAttemptAt?: number;
  lastStatusCode?: number;
  lastError?: string;
  deliveredAt?: number;
}

export interface OutboundWebhookStore {
  saveSubscription(subscription: WebhookSubscription): void;
  getSubscription(id: string): WebhookSubscription | undefined;
  listSubscriptions(workspaceId: string): WebhookSubscription[];
  saveChallenge(challenge: EndpointChallenge): void;
  getChallenge(subscriptionId: string): EndpointChallenge | undefined;
  /** Returns false when a delivery for the pair already exists. */
  enqueueDelivery(delivery: WebhookDelivery): boolean;
  getDelivery(id: string): WebhookDelivery | undefined;
  saveDelivery(delivery: WebhookDelivery): void;
  listDueDeliveries(nowMs: number, limit: number): WebhookDelivery[];
  listDeliveries(workspaceId: string): WebhookDelivery[];
}

interface StoreSnapshot {
  subscriptions: WebhookSubscription[];
  challenges: EndpointChallenge[];
  deliveries: WebhookDelivery[];
}

export class InMemoryOutboundWebhookStore implements OutboundWebhookStore {
  private subscriptions = new Map<string, WebhookSubscription>();
  private challenges = new Map<string, EndpointChallenge>();
  private deliveries = new Map<string, WebhookDelivery>();

  constructor(snapshot?: StoreSnapshot) {
    if (snapshot) {
      for (const s of snapshot.subscriptions) this.subscriptions.set(s.id, s);
      for (const c of snapshot.challenges) {
        this.challenges.set(c.subscriptionId, c);
      }
      for (const d of snapshot.deliveries) this.deliveries.set(d.id, d);
    }
  }

  /** Serialize durable state; restoring it simulates a worker restart. */
  snapshot(): StoreSnapshot {
    return JSON.parse(
      JSON.stringify({
        subscriptions: [...this.subscriptions.values()],
        challenges: [...this.challenges.values()],
        deliveries: [...this.deliveries.values()],
      }),
    ) as StoreSnapshot;
  }

  saveSubscription(subscription: WebhookSubscription): void {
    this.subscriptions.set(subscription.id, subscription);
  }
  getSubscription(id: string): WebhookSubscription | undefined {
    return this.subscriptions.get(id);
  }
  listSubscriptions(workspaceId: string): WebhookSubscription[] {
    return [...this.subscriptions.values()].filter(
      (s) => s.workspaceId === workspaceId,
    );
  }
  saveChallenge(challenge: EndpointChallenge): void {
    this.challenges.set(challenge.subscriptionId, challenge);
  }
  getChallenge(subscriptionId: string): EndpointChallenge | undefined {
    return this.challenges.get(subscriptionId);
  }
  enqueueDelivery(delivery: WebhookDelivery): boolean {
    if (this.deliveries.has(delivery.id)) return false;
    this.deliveries.set(delivery.id, delivery);
    return true;
  }
  getDelivery(id: string): WebhookDelivery | undefined {
    return this.deliveries.get(id);
  }
  saveDelivery(delivery: WebhookDelivery): void {
    this.deliveries.set(delivery.id, delivery);
  }
  listDueDeliveries(nowMs: number, limit: number): WebhookDelivery[] {
    return [...this.deliveries.values()]
      .filter((d) => d.status === 'pending' && d.nextAttemptAt <= nowMs)
      .sort((a, b) => a.nextAttemptAt - b.nextAttemptAt)
      .slice(0, limit);
  }
  listDeliveries(workspaceId: string): WebhookDelivery[] {
    return [...this.deliveries.values()].filter(
      (d) => d.workspaceId === workspaceId,
    );
  }
}

export interface DeliveryTransportRequest {
  url: string;
  body: string;
  headers: Record<string, string>;
  timeoutMs: number;
}

export type DeliveryTransport = (
  request: DeliveryTransportRequest,
) => Promise<{ status: number }>;

export interface DeliveryPolicy {
  maxAttempts: number;
  baseBackoffMs: number;
  maxBackoffMs: number;
  timeoutMs: number;
}

export const DEFAULT_DELIVERY_POLICY: DeliveryPolicy = {
  maxAttempts: 8,
  baseBackoffMs: 30_000,
  maxBackoffMs: 6 * 60 * 60 * 1000,
  timeoutMs: 10_000,
};

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

export function enqueueEventDeliveries(
  store: OutboundWebhookStore,
  event: PayoutWebhookEvent,
  nowMs: number,
): WebhookDelivery[] {
  const body = serializePayoutWebhookEvent(event);
  const enqueued: WebhookDelivery[] = [];
  for (const subscription of store.listSubscriptions(event.workspaceId)) {
    if (subscription.status !== 'active') continue;
    if (!subscription.eventTypes.includes(event.type)) continue;
    const delivery: WebhookDelivery = {
      id: `${subscription.id}:${event.id}`,
      subscriptionId: subscription.id,
      workspaceId: event.workspaceId,
      eventId: event.id,
      eventType: event.type,
      url: subscription.url,
      body,
      status: 'pending',
      attempts: 0,
      nextAttemptAt: nowMs,
      createdAt: nowMs,
    };
    if (store.enqueueDelivery(delivery)) enqueued.push(delivery);
  }
  return enqueued;
}

async function attemptDelivery(
  store: OutboundWebhookStore,
  delivery: WebhookDelivery,
  transport: DeliveryTransport,
  policy: DeliveryPolicy,
  nowMs: number,
): Promise<void> {
  const subscription = store.getSubscription(delivery.subscriptionId);
  delivery.attempts += 1;
  delivery.lastAttemptAt = nowMs;
  const fail = (error: string, retryable: boolean) => {
    delivery.lastError = error;
    if (!retryable || delivery.attempts >= policy.maxAttempts) {
      delivery.status = 'dead_letter';
    } else {
      const backoff = Math.min(
        policy.baseBackoffMs * 2 ** (delivery.attempts - 1),
        policy.maxBackoffMs,
      );
      delivery.nextAttemptAt = nowMs + backoff;
    }
    store.saveDelivery(delivery);
  };
  if (!subscription || subscription.status !== 'active') {
    fail('subscription_inactive', false);
    return;
  }
  let status: number;
  try {
    const response = await Promise.race([
      transport({
        url: delivery.url,
        body: delivery.body,
        timeoutMs: policy.timeoutMs,
        headers: {
          'content-type': 'application/json',
          'x-webhook-event-id': delivery.eventId,
          'x-webhook-event-type': delivery.eventType,
          'x-webhook-signature': signWebhookBody(
            delivery.body,
            subscription.signingKeys,
            nowMs,
          ),
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error('delivery_timeout')),
          policy.timeoutMs,
        ),
      ),
    ]);
    status = response.status;
  } catch (error) {
    fail(error instanceof Error ? error.message : 'transport_error', true);
    return;
  }
  delivery.lastStatusCode = status;
  if (status >= 200 && status < 300) {
    delivery.status = 'delivered';
    delivery.deliveredAt = nowMs;
    delivery.lastError = undefined;
    store.saveDelivery(delivery);
    return;
  }
  fail(`endpoint_status_${status}`, isRetryableStatus(status));
}

/** Delivers every due record once; safe to run on a schedule after restart. */
export async function deliverDueWebhooks(options: {
  store: OutboundWebhookStore;
  transport: DeliveryTransport;
  nowMs: number;
  policy?: DeliveryPolicy;
  limit?: number;
}): Promise<{ attempted: number; delivered: number; deadLettered: number }> {
  const policy = options.policy ?? DEFAULT_DELIVERY_POLICY;
  const due = options.store.listDueDeliveries(options.nowMs, options.limit ?? 100);
  let delivered = 0;
  let deadLettered = 0;
  for (const delivery of due) {
    await attemptDelivery(
      options.store,
      delivery,
      options.transport,
      policy,
      options.nowMs,
    );
    if (delivery.status === 'delivered') delivered += 1;
    if (delivery.status === 'dead_letter') deadLettered += 1;
  }
  return { attempted: due.length, delivered, deadLettered };
}
