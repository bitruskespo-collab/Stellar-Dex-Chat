import { describe, expect, it } from 'vitest';
import {
  InMemoryOutboundWebhookStore,
  OutboundWebhookService,
  buildPayoutWebhookEvent,
  consumeEndpointChallenge,
  issueEndpointChallenge,
  signWebhookBody,
  validateResolvedEndpointHost,
  validateWebhookEndpointUrl,
  verifyOutboundWebhookSignature,
} from './index';
import type {
  ChallengeTransport,
  DeliveryTransport,
  PayoutLifecycleChange,
} from './index';

const NOW = 1_700_000_000_000;
const actor = { workspaceId: 'ws_synthetic' };

const change: PayoutLifecycleChange = {
  workspaceId: 'ws_synthetic',
  payoutReference: 'pay_synthetic_1',
  previousStatus: 'pending',
  status: 'success',
  occurredAt: '2023-11-14T22:13:20.000Z',
  sequence: 3,
  amountMinor: 12500,
  currency: 'NGN',
};

/** Synthetic fake endpoint: echoes challenges, records deliveries. */
function fakeEndpoint(statuses: number[] = [200]) {
  const deliveries: Array<{ body: string; headers: Record<string, string> }> =
    [];
  const challenge: ChallengeTransport = async ({ body }) => ({
    status: 200,
    body: JSON.stringify({ token: JSON.parse(body).token }),
  });
  const deliver: DeliveryTransport = async ({ body, headers }) => {
    deliveries.push({ body, headers });
    return { status: statuses[Math.min(deliveries.length - 1, statuses.length - 1)] };
  };
  return { challenge, deliver, deliveries };
}

async function activeService(statuses?: number[]) {
  const store = new InMemoryOutboundWebhookStore();
  const service = new OutboundWebhookService({ store });
  const endpoint = fakeEndpoint(statuses);
  const { subscription, signingSecret } = service.createSubscription(
    actor,
    {
      url: 'https://integrator.example/webhooks/payouts',
      eventTypes: ['payout.succeeded', 'payout.failed'],
    },
    NOW,
  );
  await service.verifyEndpoint(actor, subscription.id, endpoint.challenge, NOW);
  return { store, service, endpoint, subscription, signingSecret };
}

describe('outbound payout lifecycle webhooks (#472)', () => {
  it('delivers end-to-end to a verified fake endpoint with a minimized payload', async () => {
    const { service, endpoint, signingSecret } = await activeService();
    const enqueued = service.publishPayoutChange(
      {
        ...change,
        // Internal fields must never leak into the payload.
        ...({ beneficiaryName: 'Synthetic Person', bankAccount: '0000000000' } as object),
      } as PayoutLifecycleChange,
      NOW,
    );
    expect(enqueued).toHaveLength(1);
    const result = await service.deliverDue(endpoint.deliver, NOW);
    expect(result).toEqual({ attempted: 1, delivered: 1, deadLettered: 0 });
    const { body, headers } = endpoint.deliveries[0];
    const event = JSON.parse(body);
    expect(event.type).toBe('payout.succeeded');
    expect(event.schemaVersion).toBe('1');
    expect(event.id).toMatch(/^evt_[0-9a-f]{32}$/);
    expect(body).not.toContain('Synthetic Person');
    expect(body).not.toContain('0000000000');
    expect(headers['x-webhook-event-id']).toBe(event.id);
    expect(
      verifyOutboundWebhookSignature({
        body,
        signatureHeader: headers['x-webhook-signature'],
        keys: [{ id: 'key_1', secret: signingSecret }],
        nowMs: NOW,
      }).valid,
    ).toBe(true);
  });

  it('keeps event IDs stable and deduplicates duplicate publishes', async () => {
    const { service } = await activeService();
    expect(buildPayoutWebhookEvent(change).id).toBe(
      buildPayoutWebhookEvent({ ...change }).id,
    );
    expect(service.publishPayoutChange(change, NOW)).toHaveLength(1);
    expect(service.publishPayoutChange(change, NOW + 1000)).toHaveLength(0);
    expect(service.listDeliveries(actor)).toHaveLength(1);
  });

  it('scopes subscriptions to the workspace and filters event types', async () => {
    const { service, subscription } = await activeService();
    const other = { workspaceId: 'ws_other' };
    expect(service.listSubscriptions(other)).toHaveLength(0);
    expect(() => service.disableSubscription(other, subscription.id)).toThrow(
      'subscription_not_found',
    );
    expect(
      service.publishPayoutChange({ ...change, workspaceId: 'ws_other' }, NOW),
    ).toHaveLength(0);
    // payout.pending was not subscribed.
    expect(
      service.publishPayoutChange(
        { ...change, status: 'pending', sequence: 2 },
        NOW,
      ),
    ).toHaveLength(0);
  });

  it('sends nothing before endpoint verification', async () => {
    const store = new InMemoryOutboundWebhookStore();
    const service = new OutboundWebhookService({ store });
    service.createSubscription(
      actor,
      {
        url: 'https://integrator.example/hook',
        eventTypes: ['payout.succeeded'],
      },
      NOW,
    );
    expect(service.publishPayoutChange(change, NOW)).toHaveLength(0);
  });
});

describe('at-least-once delivery (#473)', () => {
  it('retries with backoff, reusing the same event ID and body bytes', async () => {
    const { service, endpoint } = await activeService([500, 200]);
    service.publishPayoutChange(change, NOW);
    await service.deliverDue(endpoint.deliver, NOW);
    expect(endpoint.deliveries).toHaveLength(1);
    // Not due again until the backoff elapses.
    await service.deliverDue(endpoint.deliver, NOW + 1000);
    expect(endpoint.deliveries).toHaveLength(1);
    const result = await service.deliverDue(endpoint.deliver, NOW + 30_000);
    expect(result.delivered).toBe(1);
    expect(endpoint.deliveries[1].body).toBe(endpoint.deliveries[0].body);
    expect(endpoint.deliveries[1].headers['x-webhook-event-id']).toBe(
      endpoint.deliveries[0].headers['x-webhook-event-id'],
    );
  });

  it('survives a worker restart via the durable store snapshot', async () => {
    const { store, service, endpoint } = await activeService([503, 200]);
    service.publishPayoutChange(change, NOW);
    await service.deliverDue(endpoint.deliver, NOW);
    const restarted = new OutboundWebhookService({
      store: new InMemoryOutboundWebhookStore(store.snapshot()),
    });
    const result = await restarted.deliverDue(endpoint.deliver, NOW + 30_000);
    expect(result.delivered).toBe(1);
    expect(endpoint.deliveries).toHaveLength(2);
  });

  it('times out slow endpoints and dead-letters after bounded attempts', async () => {
    const { service } = await activeService();
    service.publishPayoutChange(change, NOW);
    const hanging: DeliveryTransport = () => new Promise(() => {});
    const policy = {
      maxAttempts: 2,
      baseBackoffMs: 1000,
      maxBackoffMs: 1000,
      timeoutMs: 5,
    };
    await service.deliverDue(hanging, NOW, policy);
    const result = await service.deliverDue(hanging, NOW + 1000, policy);
    expect(result.deadLettered).toBe(1);
    const [delivery] = service.listDeliveries(actor);
    expect(delivery.status).toBe('dead_letter');
    expect(delivery.lastError).toBe('delivery_timeout');
    expect(delivery.attempts).toBe(2);
  });

  it('dead-letters non-retryable 4xx responses immediately', async () => {
    const { service, endpoint } = await activeService([400]);
    service.publishPayoutChange(change, NOW);
    const result = await service.deliverDue(endpoint.deliver, NOW);
    expect(result.deadLettered).toBe(1);
    expect(service.listDeliveries(actor)[0].attempts).toBe(1);
  });
});

describe('payload signing (#474)', () => {
  const body =
    '{"id":"evt_test_vector","type":"payout.succeeded","schemaVersion":"1","createdAt":"2023-11-14T22:13:20.000Z","workspaceId":"ws_synthetic","data":{"payoutReference":"pay_synthetic_1","previousStatus":"pending","status":"success"}}';
  const key = { id: 'key_1', secret: 'whsec_synthetic_vector_secret' };

  it('matches the deterministic verification vector', () => {
    expect(signWebhookBody(body, [key], NOW)).toBe(
      't=1700000000,kid=key_1,v1=265f4f4c6a9726a1715f314e2aeb8869ce382dc30ea1e2d4dcf9936f768fc9e2',
    );
  });

  it('rejects tampered bodies and stale (replayed) signatures', () => {
    const header = signWebhookBody(body, [key], NOW);
    expect(
      verifyOutboundWebhookSignature({
        body: body.replace('success', 'failed'),
        signatureHeader: header,
        keys: [key],
        nowMs: NOW,
      }),
    ).toEqual({ valid: false, error: 'invalid_signature' });
    expect(
      verifyOutboundWebhookSignature({
        body,
        signatureHeader: header,
        keys: [key],
        nowMs: NOW + 10 * 60 * 1000,
      }),
    ).toEqual({ valid: false, error: 'stale_signature' });
  });

  it('supports overlapping keys during rotation, then retirement', async () => {
    const { service, endpoint, subscription, signingSecret } =
      await activeService();
    const rotated = service.rotateSigningKey(
      actor,
      subscription.id,
      NOW,
      60_000,
    );
    service.publishPayoutChange(change, NOW);
    await service.deliverDue(endpoint.deliver, NOW);
    const { body: delivered, headers } = endpoint.deliveries[0];
    // Both the old and new key verify during the overlap window.
    for (const candidate of [
      { id: 'key_1', secret: signingSecret },
      { id: rotated.keyId, secret: rotated.signingSecret },
    ]) {
      expect(
        verifyOutboundWebhookSignature({
          body: delivered,
          signatureHeader: headers['x-webhook-signature'],
          keys: [candidate],
          nowMs: NOW,
        }).valid,
      ).toBe(true);
    }
    // After retirement the old key no longer signs.
    const after = signWebhookBody(
      delivered,
      subscription.signingKeys,
      NOW + 61_000,
    );
    expect(after).not.toContain('kid=key_1');
    expect(after).toContain(`kid=${rotated.keyId}`);
  });
});

describe('endpoint ownership verification (#475)', () => {
  it('rejects insecure, credentialed, and private endpoint URLs', () => {
    expect(validateWebhookEndpointUrl('http://integrator.example/hook')).toEqual(
      { ok: false, error: 'insecure_scheme' },
    );
    expect(
      validateWebhookEndpointUrl('https://user:pass@integrator.example/hook'),
    ).toEqual({ ok: false, error: 'credentials_in_url' });
    expect(validateWebhookEndpointUrl('https://10.0.0.5/hook')).toEqual({
      ok: false,
      error: 'private_or_reserved_host',
    });
    expect(
      validateWebhookEndpointUrl('https://169.254.169.254/latest/meta-data'),
    ).toEqual({ ok: false, error: 'private_or_reserved_host' });
    expect(validateWebhookEndpointUrl('https://localhost/hook')).toEqual({
      ok: false,
      error: 'blocked_hostname',
    });
    expect(
      validateWebhookEndpointUrl('https://integrator.example/hook').ok,
    ).toBe(true);
  });

  it('rejects hostnames resolving to private addresses (DNS rebinding)', async () => {
    await expect(
      validateResolvedEndpointHost('integrator.example', async () => [
        '93.184.216.34',
        '192.168.1.10',
      ]),
    ).resolves.toEqual({ ok: false, error: 'private_or_reserved_host' });
    await expect(
      validateResolvedEndpointHost('integrator.example', async () => [
        '93.184.216.34',
      ]),
    ).resolves.toEqual({ ok: true });
  });

  it('leaves the endpoint inactive on redirect or wrong token', async () => {
    const store = new InMemoryOutboundWebhookStore();
    const service = new OutboundWebhookService({ store });
    const { subscription } = service.createSubscription(
      actor,
      {
        url: 'https://integrator.example/hook',
        eventTypes: ['payout.succeeded'],
      },
      NOW,
    );
    const redirecting: ChallengeTransport = async () => ({
      status: 302,
      body: '',
    });
    await expect(
      service.verifyEndpoint(actor, subscription.id, redirecting, NOW),
    ).rejects.toThrow('redirect_not_followed');
    const wrongToken: ChallengeTransport = async () => ({
      status: 200,
      body: JSON.stringify({ token: 'whc_wrong' }),
    });
    await expect(
      service.verifyEndpoint(actor, subscription.id, wrongToken, NOW),
    ).rejects.toThrow('token_mismatch');
    expect(service.listSubscriptions(actor)[0].status).toBe(
      'pending_verification',
    );
    expect(service.publishPayoutChange(change, NOW)).toHaveLength(0);
  });

  it('challenges are single-use and time-bounded', () => {
    const { token, challenge } = issueEndpointChallenge('whsub_x', NOW, 1000);
    expect(consumeEndpointChallenge(challenge, token, NOW + 500)).toEqual({
      ok: true,
    });
    expect(consumeEndpointChallenge(challenge, token, NOW + 600)).toEqual({
      ok: false,
      error: 'already_used',
    });
    const second = issueEndpointChallenge('whsub_x', NOW, 1000);
    expect(
      consumeEndpointChallenge(second.challenge, second.token, NOW + 1001),
    ).toEqual({ ok: false, error: 'expired' });
  });
});
