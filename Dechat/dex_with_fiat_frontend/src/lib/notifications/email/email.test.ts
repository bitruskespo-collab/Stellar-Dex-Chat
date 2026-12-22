import { describe, expect, it } from 'vitest';
import {
  assertPayloadMinimized,
  buildNotificationPayload,
  type NotificationSourceEvent,
} from './payload';
import {
  classifyHttpStatus,
  createHttpEmailProvider,
  FakeEmailProvider,
} from './provider';
import { EmailVerificationService } from './verification';
import { UnsubscribeService } from './unsubscribe';
import { EmailNotificationService } from './service';

const sensitiveEvent: NotificationSourceEvent = {
  category: 'payout_status',
  statusLabel: 'completed',
  actionPath: '/payouts',
  amount: 'NGN 250,000.00',
  bankAccountId: '0123456789',
  providerReference: 'prov_ref_secret_123',
};

describe('#452 minimized payloads', () => {
  it('excludes amount, bank identifier, and provider reference by default', () => {
    const payload = buildNotificationPayload(sensitiveEvent);
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain('250,000');
    expect(serialized).not.toContain('0123456789');
    expect(serialized).not.toContain('prov_ref_secret_123');
    expect(payload.disclosed).toBeUndefined();
    expect(payload.body).toContain('Sign in to the app');
    expect(payload.eventCode).toBe('payout_status');
    expect(payload.locale).toBe('en');
  });

  it('discloses only fields approved by a documented privacy decision', () => {
    const payload = buildNotificationPayload(sensitiveEvent, {
      reference: 'ADR-privacy-7',
      approvedFields: ['amount'],
      approvedBy: 'privacy-owner',
      approvedAt: '2026-12-17T00:00:00Z',
    });
    expect(payload.disclosed).toEqual({ amount: 'NGN 250,000.00' });
    expect(JSON.stringify(payload)).not.toContain('0123456789');
  });

  it('assertion catches a leaking payload and rejects external links', () => {
    expect(() =>
      assertPayloadMinimized(
        {
          category: 'payout_status',
          eventCode: 'payout_status',
          subject: 'x',
          body: 'paid 0123456789',
          actionPath: '/payouts',
          locale: 'en',
        },
        sensitiveEvent,
      ),
    ).toThrow(/leaks sensitive field/);
    expect(() =>
      buildNotificationPayload({
        ...sensitiveEvent,
        actionPath: 'https://evil.example/phish',
      }),
    ).toThrow(/relative/);
  });
});

describe('#453 provider adapter', () => {
  it('classifies acceptance, transient failure, and permanent rejection', () => {
    expect(classifyHttpStatus(202)).toBe('accepted');
    expect(classifyHttpStatus(429)).toBe('transient_failure');
    expect(classifyHttpStatus(503)).toBe('transient_failure');
    expect(classifyHttpStatus(400)).toBe('permanent_rejection');
    expect(classifyHttpStatus(422)).toBe('permanent_rejection');
  });

  it('normalizes vendor responses and injects credentials server-side', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const provider = createHttpEmailProvider({
      name: 'vendor',
      endpoint: 'https://mail.vendor.example/send',
      apiKey: 'server-side-key',
      fetchImpl: (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ id: 'msg-1' }), { status: 202 });
      }) as typeof fetch,
    });
    const outcome = await provider.send({
      to: 'user@example.com',
      from: 'no-reply@example.com',
      subject: 'Update',
      textBody: 'Sign in to view.',
      idempotencyKey: 'evt-1',
    });
    expect(outcome).toEqual({ status: 'accepted', providerMessageId: 'msg-1' });
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer server-side-key');
    expect(headers['idempotency-key']).toBe('evt-1');
    expect(String(calls[0].init.body)).not.toContain('server-side-key');
  });

  it('maps 429 with Retry-After and network errors to transient failure', async () => {
    const throttled = createHttpEmailProvider({
      name: 'vendor',
      endpoint: 'https://mail.vendor.example/send',
      apiKey: 'k',
      fetchImpl: (async () =>
        new Response('slow down', {
          status: 429,
          headers: { 'retry-after': '30' },
        })) as typeof fetch,
    });
    const email = {
      to: 'u@example.com',
      from: 'n@example.com',
      subject: 's',
      textBody: 'b',
      idempotencyKey: 'e',
    };
    expect(await throttled.send(email)).toEqual({
      status: 'transient_failure',
      reason: 'provider_http_429',
      retryAfterMs: 30000,
    });
    const offline = createHttpEmailProvider({
      name: 'vendor',
      endpoint: 'https://mail.vendor.example/send',
      apiKey: 'k',
      fetchImpl: (async () => {
        throw new Error('ECONNRESET');
      }) as typeof fetch,
    });
    expect((await offline.send(email)).status).toBe('transient_failure');
  });

  it('fake provider is deterministic and scriptable', async () => {
    const fake = new FakeEmailProvider();
    fake.script('u@example.com', [
      { status: 'permanent_rejection', reason: 'mailbox_not_found' },
    ]);
    const email = {
      to: 'u@example.com',
      from: 'n@example.com',
      subject: 's',
      textBody: 'b',
      idempotencyKey: 'e',
    };
    expect((await fake.send(email)).status).toBe('permanent_rejection');
    expect(await fake.send(email)).toEqual({
      status: 'accepted',
      providerMessageId: 'fake-1',
    });
    expect(fake.sent).toHaveLength(2);
  });
});

describe('#454 email ownership verification', () => {
  it('verifies once; replay is denied', () => {
    const svc = new EmailVerificationService(() => 1_000);
    const { token } = svc.issue('acct-1', 'User@Example.com');
    expect(svc.canReceivePayoutNotices('acct-1', 'user@example.com')).toBe(false);
    expect(svc.verify(token, 'acct-1', 'user@example.com').ok).toBe(true);
    expect(svc.canReceivePayoutNotices('acct-1', 'user@example.com')).toBe(true);
    expect(svc.verify(token, 'acct-1', 'user@example.com')).toEqual({
      ok: false,
      reason: 'already_used',
    });
  });

  it('expires tokens and scopes them to account and address', () => {
    let now = 0;
    const svc = new EmailVerificationService(() => now);
    const first = svc.issue('acct-1', 'a@example.com');
    expect(svc.verify(first.token, 'acct-2', 'a@example.com')).toEqual({
      ok: false,
      reason: 'scope_mismatch',
    });
    expect(svc.verify(first.token, 'acct-1', 'b@example.com')).toEqual({
      ok: false,
      reason: 'scope_mismatch',
    });
    now = 25 * 60 * 60 * 1000;
    expect(svc.verify(first.token, 'acct-1', 'a@example.com')).toEqual({
      ok: false,
      reason: 'expired',
    });
    expect(svc.verify('not-a-token', 'acct-1', 'a@example.com')).toEqual({
      ok: false,
      reason: 'unknown_token',
    });
  });

  it('address change invalidates verification and outstanding tokens', () => {
    const svc = new EmailVerificationService(() => 0);
    const { token } = svc.issue('acct-1', 'old@example.com');
    svc.verify(token, 'acct-1', 'old@example.com');
    expect(svc.isVerified('acct-1', 'old@example.com')).toBe(true);
    const pending = svc.issue('acct-1', 'new@example.com');
    svc.onAddressChanged('acct-1');
    expect(svc.isVerified('acct-1', 'old@example.com')).toBe(false);
    expect(svc.verify(pending.token, 'acct-1', 'new@example.com')).toEqual({
      ok: false,
      reason: 'unknown_token',
    });
    expect(svc.canReceivePayoutNotices('acct-1', 'new@example.com')).toBe(false);
  });
});

describe('#455 one-click unsubscribe', () => {
  it('applies idempotently and is scoped to one category', () => {
    const svc = new UnsubscribeService();
    const token = svc.issue('acct-1', 'payout_status');
    expect(svc.apply(token)).toMatchObject({ ok: true, alreadyUnsubscribed: false });
    expect(svc.apply(token)).toMatchObject({ ok: true, alreadyUnsubscribed: true });
    expect(svc.isOptedOut('acct-1', 'payout_status')).toBe(true);
    expect(svc.isOptedOut('acct-1', 'payout_receipt')).toBe(false);
    expect(svc.isOptedOut('acct-2', 'payout_status')).toBe(false);
    svc.resubscribe('acct-1', 'payout_status');
    expect(svc.isOptedOut('acct-1', 'payout_status')).toBe(false);
  });

  it('tokens are revocable and unknown tokens are denied', () => {
    const svc = new UnsubscribeService();
    const token = svc.issue('acct-1', 'product_update');
    svc.revokeAll('acct-1');
    expect(svc.apply(token)).toEqual({ ok: false, reason: 'revoked' });
    expect(svc.apply('nope')).toEqual({ ok: false, reason: 'unknown_token' });
  });

  it('mandatory security mail cannot be unsubscribed and carries no header', () => {
    const svc = new UnsubscribeService();
    expect(() => svc.issue('acct-1', 'security_alert')).toThrow(/mandatory/);
    expect(
      svc.headersFor('acct-1', 'security_alert', (t) => `https://app.example/u?t=${t}`),
    ).toEqual({});
    expect(svc.isOptedOut('acct-1', 'security_alert')).toBe(false);
  });

  it('emits RFC 8058 one-click headers for optional categories', () => {
    const svc = new UnsubscribeService();
    const headers = svc.headersFor(
      'acct-1',
      'payout_status',
      (t) => `https://app.example/api/notifications/unsubscribe?token=${t}`,
    );
    expect(headers['List-Unsubscribe']).toMatch(
      /^<https:\/\/app\.example\/api\/notifications\/unsubscribe\?token=.+>$/,
    );
    expect(headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
  });
});

describe('#451 localized templates', () => {
  it('renders localized copy with stable event codes and localized dates/amounts', () => {
    const event: NotificationSourceEvent = {
      category: 'payout_status',
      eventCode: 'payout.status.completed',
      statusLabel: 'completed',
      actionPath: '/payouts/abc123',
      occurredAt: '2026-12-17T15:30:00Z',
      amount: 'USD 1250.5',
      bankAccountId: '0123456789',
      providerReference: 'prov_ref_secret_123',
    };
    const decision = {
      reference: 'ADR-privacy-7',
      approvedFields: ['amount'] as const,
      approvedBy: 'privacy-owner',
      approvedAt: '2026-12-17T00:00:00Z',
    };
    const fr = buildNotificationPayload(event, decision, { locale: 'fr-FR' });
    expect(fr.eventCode).toBe('payout.status.completed');
    expect(fr.locale).toBe('fr');
    expect(fr.subject).toBe('Mise a jour de votre paiement');
    expect(fr.body).toContain("Il y a une mise a jour pour vous : completed.");
    expect(fr.body).toContain('Heure:');
    expect(fr.disclosed?.amount).toContain('USD');
    expect(fr.disclosed?.amount).not.toBe('USD 1250.5');
    expect(JSON.stringify(fr)).not.toContain('0123456789');
    expect(JSON.stringify(fr)).not.toContain('prov_ref_secret_123');
    expect(JSON.stringify(fr)).toContain('/payouts/abc123'); // identifier/path preserved
  });

  it('falls back safely for unsupported locales and never localizes transaction identifiers', () => {
    const event: NotificationSourceEvent = {
      category: 'security_alert',
      eventCode: 'security.alert.tx_9f8e7d',
      statusLabel: 'action required',
      actionPath: '/settings/security',
      occurredAt: 'not-a-date',
      providerReference: 'prov_ref_secret_123',
    };
    const payload = buildNotificationPayload(event, undefined, { locale: 'xx-ZZ' });
    expect(payload.locale).toBe('en');
    expect(payload.eventCode).toBe('security.alert.tx_9f8e7d');
    expect(payload.subject).toBe('Security alert for your account');
    expect(payload.body).toContain('Security notice: action required.');
    expect(payload.body).not.toContain('Time:');
    expect(JSON.stringify(payload)).not.toContain('prov_ref_secret_123');
  });

  it('keeps snapshots stable for supported locales', () => {
    const event: NotificationSourceEvent = {
      category: 'payout_receipt',
      eventCode: 'payout.receipt.ready',
      statusLabel: 'ready',
      actionPath: '/payouts/receipt/42',
      occurredAt: '2026-01-02T03:04:05Z',
      amount: 'EUR 99.99',
    };
    const decision = {
      reference: 'ADR-privacy-7',
      approvedFields: ['amount'] as const,
      approvedBy: 'privacy-owner',
      approvedAt: '2026-12-17T00:00:00Z',
    };
    const locales = ['en', 'fr', 'es', 'pt', 'de'] as const;
    const rendered = Object.fromEntries(
      locales.map((locale) => [
        locale,
        buildNotificationPayload(event, decision, { locale }),
      ]),
    );
    expect(rendered).toMatchSnapshot();
  });
});

describe('orchestration', () => {
  function setup() {
    const provider = new FakeEmailProvider();
    const verification = new EmailVerificationService(() => 0);
    const unsubscribe = new UnsubscribeService();
    const service = new EmailNotificationService({
      provider,
      verification,
      unsubscribe,
      fromAddress: 'no-reply@example.com',
      appBaseUrl: 'https://app.example',
    });
    return { provider, verification, unsubscribe, service };
  }

  it('denies payout notices to unverified addresses', async () => {
    const { provider, service } = setup();
    const result = await service.send({
      accountId: 'acct-1',
      email: 'user@example.com',
      event: sensitiveEvent,
      idempotencyKey: 'evt-1',
    });
    expect(result).toEqual({ status: 'denied_unverified' });
    expect(provider.sent).toHaveLength(0);
  });

  it('sends minimized mail with unsubscribe headers once verified', async () => {
    const { provider, verification, service } = setup();
    const { token } = verification.issue('acct-1', 'user@example.com');
    verification.verify(token, 'acct-1', 'user@example.com');
    const result = await service.send({
      accountId: 'acct-1',
      email: 'user@example.com',
      event: sensitiveEvent,
      idempotencyKey: 'evt-1',
    });
    expect(result.status).toBe('sent');
    expect(provider.sent).toHaveLength(1);
    const sent = provider.sent[0];
    expect(sent.textBody).not.toContain('250,000');
    expect(sent.textBody).not.toContain('0123456789');
    expect(sent.headers?.['List-Unsubscribe-Post']).toBe(
      'List-Unsubscribe=One-Click',
    );
  });

  it('skips unsubscribed optional mail but always sends security alerts', async () => {
    const { provider, verification, unsubscribe, service } = setup();
    const { token } = verification.issue('acct-1', 'user@example.com');
    verification.verify(token, 'acct-1', 'user@example.com');
    unsubscribe.apply(unsubscribe.issue('acct-1', 'payout_status'));
    expect(
      (
        await service.send({
          accountId: 'acct-1',
          email: 'user@example.com',
          event: sensitiveEvent,
          idempotencyKey: 'evt-1',
        })
      ).status,
    ).toBe('skipped_unsubscribed');
    const alert = await service.send({
      accountId: 'acct-1',
      email: 'user@example.com',
      event: {
        category: 'security_alert',
        statusLabel: 'new sign-in detected',
        actionPath: '/settings/security',
      },
      idempotencyKey: 'evt-2',
    });
    expect(alert.status).toBe('sent');
    expect(provider.sent[0].headers).toEqual({});
  });
});
