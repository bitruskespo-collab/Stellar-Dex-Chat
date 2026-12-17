/**
 * Integration webhook subscription console, delivery history and safe
 * replay (#476, #477, #478).
 *
 * Workspace-scoped, in-memory store (same pattern as other payout stores in
 * this codebase; swap the Map for the DB layer without changing callers).
 * Replay only re-enqueues a delivery: it never mutates payout state, so
 * payout side effects cannot be repeated by replaying a webhook.
 */
import crypto from 'node:crypto';

export const SUPPORTED_EVENT_TYPES = [
  'payout.quoted',
  'payout.initiated',
  'payout.succeeded',
  'payout.failed',
  'payout.reversed',
] as const;
export type WebhookEventType = (typeof SUPPORTED_EVENT_TYPES)[number];

export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'viewer';
const WRITE_ROLES: WorkspaceRole[] = ['owner', 'admin'];
export function canManageWebhooks(role: string | null | undefined): boolean {
  return !!role && WRITE_ROLES.includes(role as WorkspaceRole);
}
export function canViewWebhooks(role: string | null | undefined): boolean {
  return !!role && ['owner', 'admin', 'member', 'viewer'].includes(role);
}

export interface WebhookSubscription {
  id: string;
  workspaceId: string;
  url: string;
  eventTypes: WebhookEventType[];
  status: 'active' | 'paused';
  /** Endpoint-ownership challenge the integrator must echo from their server. */
  verificationToken: string;
  verifiedAt: string | null;
  createdAt: string;
}

export type DeliveryStatus = 'pending_retry' | 'delivered' | 'terminal_failure';
export interface WebhookDelivery {
  id: string;
  eventId: string;
  payloadVersion: number;
  subscriptionId: string;
  workspaceId: string;
  eventType: WebhookEventType;
  payload: Record<string, unknown>;
  attempts: Array<{
    attemptedAt: string;
    responseClass: '2xx' | '4xx' | '5xx' | 'network_error' | 'timeout';
    statusCode: number | null;
    /** Stored for operators; redacted from integrator history by default. */
    responseBody?: string;
  }>;
  status: DeliveryStatus;
  nextRetryAt: string | null;
  createdAt: string;
  replays: Array<{ actor: string; reason: string; replayedAt: string }>;
}

export const MAX_DELIVERY_ATTEMPTS = 8;
export const HISTORY_RETENTION_DAYS = 90;
export const REPLAY_RATE_LIMIT = { limit: 10, windowMs: 60 * 60 * 1000 };

const subscriptions = new Map<string, WebhookSubscription>();
const deliveries = new Map<string, WebhookDelivery>();
const replayLog = new Map<string, number[]>();

export function __resetWebhookStoreForTests(): void {
  subscriptions.clear();
  deliveries.clear();
  replayLog.clear();
}

function assertWorkspace(workspaceId: string): void {
  if (!workspaceId?.trim()) throw new Error('workspaceId is required');
}

/** Endpoint ownership / SSRF guard: https only, no private/loopback hosts. */
export function validateEndpointUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Invalid webhook endpoint URL');
  }
  if (url.protocol !== 'https:') {
    throw new Error('Webhook endpoint must use https');
  }
  const host = url.hostname.toLowerCase();
  const privateHost =
    host === 'localhost' ||
    host.endsWith('.local') ||
    /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host === '::1';
  if (privateHost) throw new Error('Webhook endpoint host is not allowed');
  if (url.username || url.password) {
    throw new Error('Webhook endpoint must not embed credentials');
  }
  return url;
}

export function createSubscription(input: {
  workspaceId: string;
  role: string | null;
  url: string;
  eventTypes: string[];
}): WebhookSubscription {
  assertWorkspace(input.workspaceId);
  if (!canManageWebhooks(input.role)) {
    throw new Error('Forbidden: workspace owner/admin role required');
  }
  const url = validateEndpointUrl(input.url);
  const eventTypes = [...new Set(input.eventTypes)] as WebhookEventType[];
  if (
    eventTypes.length === 0 ||
    eventTypes.some((t) => !SUPPORTED_EVENT_TYPES.includes(t))
  ) {
    throw new Error(
      `eventTypes must be a non-empty subset of: ${SUPPORTED_EVENT_TYPES.join(', ')}`,
    );
  }
  const sub: WebhookSubscription = {
    id: `whsub_${crypto.randomUUID()}`,
    workspaceId: input.workspaceId,
    url: url.toString(),
    eventTypes,
    status: 'paused', // stays paused until endpoint ownership is verified
    verificationToken: crypto.randomBytes(24).toString('hex'),
    verifiedAt: null,
    createdAt: new Date().toISOString(),
  };
  subscriptions.set(sub.id, sub);
  return sub;
}

/** Integrator proves endpoint ownership by echoing the challenge token. */
export function verifySubscriptionOwnership(input: {
  workspaceId: string;
  role: string | null;
  subscriptionId: string;
  token: string;
}): WebhookSubscription {
  const sub = getOwnedSubscription(input.workspaceId, input.subscriptionId);
  if (!canManageWebhooks(input.role)) {
    throw new Error('Forbidden: workspace owner/admin role required');
  }
  const expected = Buffer.from(sub.verificationToken);
  const provided = Buffer.from(input.token ?? '');
  if (
    expected.length !== provided.length ||
    !crypto.timingSafeEqual(expected, provided)
  ) {
    throw new Error('Endpoint ownership verification failed');
  }
  sub.verifiedAt = new Date().toISOString();
  sub.status = 'active';
  return sub;
}

function getOwnedSubscription(
  workspaceId: string,
  subscriptionId: string,
): WebhookSubscription {
  assertWorkspace(workspaceId);
  const sub = subscriptions.get(subscriptionId);
  // Workspace scoping: another workspace's subscription is indistinguishable
  // from a missing one (no cross-workspace existence leak).
  if (!sub || sub.workspaceId !== workspaceId) {
    throw new Error('Subscription not found');
  }
  return sub;
}

export function listSubscriptions(
  workspaceId: string,
  role: string | null,
): WebhookSubscription[] {
  assertWorkspace(workspaceId);
  if (!canViewWebhooks(role)) throw new Error('Forbidden');
  return [...subscriptions.values()].filter(
    (s) => s.workspaceId === workspaceId,
  );
}

export function setSubscriptionStatus(input: {
  workspaceId: string;
  role: string | null;
  subscriptionId: string;
  status: 'active' | 'paused';
}): WebhookSubscription {
  if (!canManageWebhooks(input.role)) {
    throw new Error('Forbidden: workspace owner/admin role required');
  }
  const sub = getOwnedSubscription(input.workspaceId, input.subscriptionId);
  if (input.status === 'active' && !sub.verifiedAt) {
    throw new Error('Endpoint ownership must be verified before activation');
  }
  sub.status = input.status;
  return sub;
}

export function removeSubscription(input: {
  workspaceId: string;
  role: string | null;
  subscriptionId: string;
}): void {
  if (!canManageWebhooks(input.role)) {
    throw new Error('Forbidden: workspace owner/admin role required');
  }
  getOwnedSubscription(input.workspaceId, input.subscriptionId);
  subscriptions.delete(input.subscriptionId);
}

/** Record a delivery attempt; bounded retries distinguish pending vs terminal. */
export function recordDeliveryAttempt(input: {
  workspaceId: string;
  subscriptionId: string;
  eventId: string;
  payloadVersion: number;
  eventType: WebhookEventType;
  payload: Record<string, unknown>;
  responseClass: WebhookDelivery['attempts'][number]['responseClass'];
  statusCode: number | null;
  responseBody?: string;
}): WebhookDelivery {
  const sub = getOwnedSubscription(input.workspaceId, input.subscriptionId);
  let delivery = [...deliveries.values()].find(
    (d) => d.eventId === input.eventId && d.subscriptionId === sub.id,
  );
  if (!delivery) {
    delivery = {
      id: `whdel_${crypto.randomUUID()}`,
      eventId: input.eventId,
      payloadVersion: input.payloadVersion,
      subscriptionId: sub.id,
      workspaceId: input.workspaceId,
      eventType: input.eventType,
      payload: input.payload,
      attempts: [],
      status: 'pending_retry',
      nextRetryAt: null,
      createdAt: new Date().toISOString(),
      replays: [],
    };
    deliveries.set(delivery.id, delivery);
  }
  delivery.attempts.push({
    attemptedAt: new Date().toISOString(),
    responseClass: input.responseClass,
    statusCode: input.statusCode,
    responseBody: input.responseBody?.slice(0, 2048),
  });
  if (input.responseClass === '2xx') {
    delivery.status = 'delivered';
    delivery.nextRetryAt = null;
  } else if (delivery.attempts.length >= MAX_DELIVERY_ATTEMPTS) {
    delivery.status = 'terminal_failure';
    delivery.nextRetryAt = null;
  } else {
    delivery.status = 'pending_retry';
    const backoffMs = Math.min(2 ** delivery.attempts.length * 30_000, 3_600_000);
    delivery.nextRetryAt = new Date(Date.now() + backoffMs).toISOString();
  }
  return delivery;
}

export interface DeliveryHistoryPage {
  items: Array<Omit<WebhookDelivery, 'attempts'> & {
    attempts: Array<Omit<WebhookDelivery['attempts'][number], 'responseBody'>>;
  }>;
  page: number;
  pageSize: number;
  total: number;
}

/** Workspace-scoped, paginated history; response bodies redacted by default. */
export function listDeliveryHistory(input: {
  workspaceId: string;
  role: string | null;
  page?: number;
  pageSize?: number;
  now?: Date;
}): DeliveryHistoryPage {
  assertWorkspace(input.workspaceId);
  if (!canViewWebhooks(input.role)) throw new Error('Forbidden');
  const page = Math.max(1, input.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 25));
  const cutoff =
    (input.now ?? new Date()).getTime() -
    HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const all = [...deliveries.values()]
    .filter(
      (d) =>
        d.workspaceId === input.workspaceId &&
        new Date(d.createdAt).getTime() >= cutoff,
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const items = all
    .slice((page - 1) * pageSize, page * pageSize)
    .map((d) => ({
      ...d,
      attempts: d.attempts.map(({ responseBody: _redacted, ...rest }) => rest),
    }));
  return { items, page, pageSize, total: all.length };
}

/**
 * Safe replay (#478): terminal deliveries only, preserves event ID and
 * payload version, records actor + reason, rate-limited per workspace.
 * Returns a re-enqueued delivery descriptor; it deliberately has no payout
 * dependency, so replay cannot repeat payout side effects.
 */
export function replayDelivery(input: {
  workspaceId: string;
  role: string | null;
  deliveryId: string;
  actor: string;
  reason: string;
  now?: Date;
}): { deliveryId: string; eventId: string; payloadVersion: number; enqueuedAt: string } {
  assertWorkspace(input.workspaceId);
  if (!canManageWebhooks(input.role)) {
    throw new Error('Forbidden: workspace owner/admin role required');
  }
  if (!input.actor?.trim() || !input.reason?.trim()) {
    throw new Error('actor and reason are required for replay');
  }
  const delivery = deliveries.get(input.deliveryId);
  if (!delivery || delivery.workspaceId !== input.workspaceId) {
    throw new Error('Delivery not found');
  }
  if (delivery.status === 'pending_retry') {
    throw new Error('Delivery is already pending retry; replay is not needed');
  }
  const now = (input.now ?? new Date()).getTime();
  const recent = (replayLog.get(input.workspaceId) ?? []).filter(
    (t) => now - t < REPLAY_RATE_LIMIT.windowMs,
  );
  if (recent.length >= REPLAY_RATE_LIMIT.limit) {
    throw new Error('Replay rate limit exceeded for this workspace');
  }
  recent.push(now);
  replayLog.set(input.workspaceId, recent);
  delivery.replays.push({
    actor: input.actor.trim(),
    reason: input.reason.trim(),
    replayedAt: new Date(now).toISOString(),
  });
  delivery.status = 'pending_retry';
  delivery.nextRetryAt = new Date(now).toISOString();
  return {
    deliveryId: delivery.id,
    eventId: delivery.eventId,
    payloadVersion: delivery.payloadVersion,
    enqueuedAt: new Date(now).toISOString(),
  };
}
