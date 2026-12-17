import { randomBytes } from 'node:crypto';
import type { PayoutWebhookEventType, PayoutLifecycleChange } from './events';
import { buildPayoutWebhookEvent, PAYOUT_WEBHOOK_EVENT_TYPES } from './events';
import type {
  DeliveryPolicy,
  DeliveryTransport,
  OutboundWebhookStore,
  WebhookDelivery,
  WebhookSubscription,
} from './delivery';
import { deliverDueWebhooks, enqueueEventDeliveries } from './delivery';
import type {
  ChallengeTransport,
  EndpointUrlPolicy,
} from './endpointVerification';
import {
  consumeEndpointChallenge,
  issueEndpointChallenge,
  runEndpointChallenge,
  validateResolvedEndpointHost,
  validateWebhookEndpointUrl,
} from './endpointVerification';

/**
 * Workspace-scoped outbound payout webhooks (#472-#475).
 *
 * Lifecycle: create subscription (inactive) -> endpoint challenge (#475) ->
 * active -> payout transitions are published to the durable outbox (#473)
 * and delivered signed (#474). Every operation is authorized against the
 * caller's workspace; other workspaces' subscriptions are invisible.
 */
export interface WebhookActor {
  workspaceId: string;
}

export class OutboundWebhookError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = 'OutboundWebhookError';
  }
}

export interface OutboundWebhookServiceOptions {
  store: OutboundWebhookStore;
  urlPolicy?: EndpointUrlPolicy;
  /** Optional DNS check, re-run before activation (rebinding guard). */
  resolveHost?: (hostname: string) => Promise<string[]>;
  challengeTtlMs?: number;
}

export class OutboundWebhookService {
  constructor(private readonly options: OutboundWebhookServiceOptions) {}

  private get store(): OutboundWebhookStore {
    return this.options.store;
  }

  private requireSubscription(
    actor: WebhookActor,
    subscriptionId: string,
  ): WebhookSubscription {
    const subscription = this.store.getSubscription(subscriptionId);
    if (!subscription || subscription.workspaceId !== actor.workspaceId) {
      throw new OutboundWebhookError('subscription_not_found');
    }
    return subscription;
  }

  /**
   * Creates an inactive subscription and its signing secret (returned once).
   * No payout data is sent until `verifyEndpoint` succeeds.
   */
  createSubscription(
    actor: WebhookActor,
    input: { url: string; eventTypes: PayoutWebhookEventType[] },
    nowMs: number,
  ): { subscription: WebhookSubscription; signingSecret: string } {
    const validated = validateWebhookEndpointUrl(
      input.url,
      this.options.urlPolicy,
    );
    if (!validated.ok) throw new OutboundWebhookError(validated.error);
    const eventTypes = [...new Set(input.eventTypes)];
    if (
      eventTypes.length === 0 ||
      eventTypes.some((type) => !PAYOUT_WEBHOOK_EVENT_TYPES.includes(type))
    ) {
      throw new OutboundWebhookError('invalid_event_types');
    }
    const signingSecret = `whsec_${randomBytes(24).toString('hex')}`;
    const subscription: WebhookSubscription = {
      id: `whsub_${randomBytes(12).toString('hex')}`,
      workspaceId: actor.workspaceId,
      url: validated.url.toString(),
      eventTypes,
      status: 'pending_verification',
      signingKeys: [{ id: 'key_1', secret: signingSecret }],
      createdAt: nowMs,
    };
    this.store.saveSubscription(subscription);
    return { subscription, signingSecret };
  }

  listSubscriptions(actor: WebhookActor): WebhookSubscription[] {
    return this.store.listSubscriptions(actor.workspaceId);
  }

  disableSubscription(
    actor: WebhookActor,
    subscriptionId: string,
  ): WebhookSubscription {
    const subscription = this.requireSubscription(actor, subscriptionId);
    subscription.status = 'disabled';
    this.store.saveSubscription(subscription);
    return subscription;
  }

  /**
   * Runs the ownership challenge (#475). Failure — redirect, wrong token,
   * expiry, private DNS answer — leaves the endpoint inactive.
   */
  async verifyEndpoint(
    actor: WebhookActor,
    subscriptionId: string,
    transport: ChallengeTransport,
    nowMs: number,
  ): Promise<WebhookSubscription> {
    const subscription = this.requireSubscription(actor, subscriptionId);
    const validated = validateWebhookEndpointUrl(
      subscription.url,
      this.options.urlPolicy,
    );
    if (!validated.ok) throw new OutboundWebhookError(validated.error);
    if (this.options.resolveHost) {
      const resolved = await validateResolvedEndpointHost(
        validated.url.hostname,
        this.options.resolveHost,
        this.options.urlPolicy,
      );
      if (!resolved.ok) throw new OutboundWebhookError(resolved.error);
    }
    const { token, challenge } = issueEndpointChallenge(
      subscription.id,
      nowMs,
      this.options.challengeTtlMs,
    );
    this.store.saveChallenge(challenge);
    const result = await runEndpointChallenge({
      url: subscription.url,
      token,
      transport,
    });
    if (!result.ok) throw new OutboundWebhookError(result.error);
    const consumed = consumeEndpointChallenge(challenge, token, nowMs);
    if (!consumed.ok) throw new OutboundWebhookError(consumed.error);
    this.store.saveChallenge(challenge);
    subscription.status = 'active';
    subscription.verifiedAt = nowMs;
    this.store.saveSubscription(subscription);
    return subscription;
  }

  /**
   * Adds a signing key and retires the previous ones after an overlap
   * window, so receivers can rotate without dropping deliveries (#474).
   */
  rotateSigningKey(
    actor: WebhookActor,
    subscriptionId: string,
    nowMs: number,
    overlapMs: number = 24 * 60 * 60 * 1000,
  ): { keyId: string; signingSecret: string } {
    const subscription = this.requireSubscription(actor, subscriptionId);
    const signingSecret = `whsec_${randomBytes(24).toString('hex')}`;
    const keyId = `key_${subscription.signingKeys.length + 1}`;
    for (const key of subscription.signingKeys) {
      if (key.retireAt === undefined) key.retireAt = nowMs + overlapMs;
    }
    subscription.signingKeys.push({ id: keyId, secret: signingSecret });
    this.store.saveSubscription(subscription);
    return { keyId, signingSecret };
  }

  /**
   * Publishes a normalized payout transition to the durable outbox (#472,
   * #473). Synchronous enqueue only — delivery happens in the worker, so
   * payout processing never waits on subscribers. Duplicate publishes of
   * the same transition enqueue nothing new.
   */
  publishPayoutChange(
    change: PayoutLifecycleChange,
    nowMs: number,
  ): WebhookDelivery[] {
    const event = buildPayoutWebhookEvent(change);
    return enqueueEventDeliveries(this.store, event, nowMs);
  }

  async deliverDue(
    transport: DeliveryTransport,
    nowMs: number,
    policy?: DeliveryPolicy,
  ): Promise<{ attempted: number; delivered: number; deadLettered: number }> {
    return deliverDueWebhooks({
      store: this.store,
      transport,
      nowMs,
      policy,
    });
  }

  listDeliveries(actor: WebhookActor): WebhookDelivery[] {
    return this.store.listDeliveries(actor.workspaceId);
  }
}
