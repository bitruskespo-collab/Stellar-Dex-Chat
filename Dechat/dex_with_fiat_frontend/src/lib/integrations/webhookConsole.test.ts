import { describe, it, expect, beforeEach } from 'vitest';
import {
  __resetWebhookStoreForTests,
  createSubscription,
  verifySubscriptionOwnership,
  setSubscriptionStatus,
  removeSubscription,
  listSubscriptions,
  recordDeliveryAttempt,
  listDeliveryHistory,
  replayDelivery,
  MAX_DELIVERY_ATTEMPTS,
} from './webhookConsole';

const ws = 'ws_synthetic_1';
function makeSub() {
  return createSubscription({
    workspaceId: ws, role: 'admin',
    url: 'https://example.com/hooks', eventTypes: ['payout.succeeded'],
  });
}
function terminalDelivery() {
  const sub = makeSub();
  let d;
  for (let i = 0; i < MAX_DELIVERY_ATTEMPTS; i++) {
    d = recordDeliveryAttempt({
      workspaceId: ws, subscriptionId: sub.id, eventId: 'evt_1',
      payloadVersion: 3, eventType: 'payout.succeeded',
      payload: { payoutId: 'pay_synthetic' },
      responseClass: '5xx', statusCode: 500, responseBody: 'secret-body',
    });
  }
  return d!;
}

describe('webhook subscription console (#476)', () => {
  beforeEach(() => __resetWebhookStoreForTests());
  it('enforces workspace roles server-side', () => {
    expect(() => createSubscription({ workspaceId: ws, role: 'viewer', url: 'https://example.com/h', eventTypes: ['payout.failed'] })).toThrow(/Forbidden/);
    expect(() => listSubscriptions(ws, null)).toThrow(/Forbidden/);
  });
  it('validates endpoint ownership and URL safety', () => {
    expect(() => createSubscription({ workspaceId: ws, role: 'owner', url: 'http://example.com/h', eventTypes: ['payout.failed'] })).toThrow(/https/);
    expect(() => createSubscription({ workspaceId: ws, role: 'owner', url: 'https://127.0.0.1/h', eventTypes: ['payout.failed'] })).toThrow(/not allowed/);
    const sub = makeSub();
    expect(sub.status).toBe('paused');
    expect(() => setSubscriptionStatus({ workspaceId: ws, role: 'admin', subscriptionId: sub.id, status: 'active' })).toThrow(/ownership/);
    expect(() => verifySubscriptionOwnership({ workspaceId: ws, role: 'admin', subscriptionId: sub.id, token: 'wrong' })).toThrow(/verification failed/);
    const verified = verifySubscriptionOwnership({ workspaceId: ws, role: 'admin', subscriptionId: sub.id, token: sub.verificationToken });
    expect(verified.status).toBe('active');
  });
  it('rejects unsupported event types and cross-workspace access', () => {
    expect(() => createSubscription({ workspaceId: ws, role: 'admin', url: 'https://example.com/h', eventTypes: ['nope'] })).toThrow(/eventTypes/);
    const sub = makeSub();
    expect(() => removeSubscription({ workspaceId: 'ws_other', role: 'admin', subscriptionId: sub.id })).toThrow(/not found/);
  });
});

describe('delivery history (#477)', () => {
  beforeEach(() => __resetWebhookStoreForTests());
  it('is workspace-scoped, paginated, redacted, pending vs terminal', () => {
    const d = terminalDelivery();
    expect(d.status).toBe('terminal_failure');
    const page = listDeliveryHistory({ workspaceId: ws, role: 'member', page: 1, pageSize: 10 });
    expect(page.total).toBe(1);
    expect(page.items[0].attempts[0]).not.toHaveProperty('responseBody');
    expect(listDeliveryHistory({ workspaceId: 'ws_other', role: 'member' }).total).toBe(0);
    expect(() => listDeliveryHistory({ workspaceId: ws, role: null })).toThrow(/Forbidden/);
  });
});

describe('safe replay (#478)', () => {
  beforeEach(() => __resetWebhookStoreForTests());
  it('preserves event id/version, records actor+reason, no payout mutation', () => {
    const d = terminalDelivery();
    const payloadBefore = JSON.stringify(d.payload);
    const replay = replayDelivery({ workspaceId: ws, role: 'admin', deliveryId: d.id, actor: 'op_synthetic', reason: 'endpoint fixed' });
    expect(replay.eventId).toBe('evt_1');
    expect(replay.payloadVersion).toBe(3);
    expect(JSON.stringify(d.payload)).toBe(payloadBefore);
    expect(d.replays[0]).toMatchObject({ actor: 'op_synthetic', reason: 'endpoint fixed' });
  });
  it('requires authorization, actor and reason; rate-limits', () => {
    const d = terminalDelivery();
    expect(() => replayDelivery({ workspaceId: ws, role: 'viewer', deliveryId: d.id, actor: 'a', reason: 'r' })).toThrow(/Forbidden/);
    expect(() => replayDelivery({ workspaceId: ws, role: 'admin', deliveryId: d.id, actor: '', reason: '' })).toThrow(/required/);
    for (let i = 0; i < 10; i++) {
      d.status = 'terminal_failure';
      replayDelivery({ workspaceId: ws, role: 'admin', deliveryId: d.id, actor: 'a', reason: 'r' });
    }
    d.status = 'terminal_failure';
    expect(() => replayDelivery({ workspaceId: ws, role: 'admin', deliveryId: d.id, actor: 'a', reason: 'r' })).toThrow(/rate limit/);
  });
});
