import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  isInQuietHours,
  parseNotificationPreferences,
  validateNotificationPreferences,
  type NotificationPreferences,
} from '../preferences';
import { buildPayoutDigest } from '../payoutDigest';
import {
  DeliveryMetricsAggregator,
  recordDeliveryOutcome,
} from '../deliveryMetrics';
import { derivePushStatus, probePushStatus } from '../pushSubscription';

const prefs = (
  overrides: Partial<NotificationPreferences> = {},
): NotificationPreferences => ({
  ...structuredClone(DEFAULT_NOTIFICATION_PREFERENCES),
  channels: { in_app: true, email: true, push: false },
  digestFrequency: 'weekly',
  ...overrides,
});

const NOW = new Date('2026-12-17T12:00:00');
const record = (
  id: string,
  ownerId: string,
  status: string,
  updatedAt: string,
) => ({
  id,
  ownerId,
  status,
  updatedAt,
  amount: '999.00',
  bankAccount: '0123456789',
  recipient: 'secret@example.com',
});

describe('payout digest (#456)', () => {
  it('includes only authorized records inside the bounded window', () => {
    const digest = buildPayoutDigest(
      [
        record('1', 'user-1', 'paid_out', '2026-12-16T12:00:00'),
        record('2', 'user-1', 'processing', '2026-12-15T12:00:00'),
        record('3', 'user-2', 'paid_out', '2026-12-16T12:00:00'),
        record('4', 'user-1', 'paid_out', '2026-01-01T12:00:00'),
      ],
      prefs(),
      { ownerId: 'user-1', now: NOW, windowDays: 7 },
    );
    expect(digest.state).toBe('ready');
    expect(digest.completedCount).toBe(1);
    expect(digest.unresolvedCount).toBe(1);
    expect(digest.detailsPath).toBe('/payouts');
    // Sensitive record fields never leak into the digest.
    expect(JSON.stringify(digest)).not.toContain('999.00');
    expect(JSON.stringify(digest)).not.toContain('0123456789');
    expect(JSON.stringify(digest)).not.toContain('secret@example.com');
  });

  it('respects opt-in, unsubscribe and quiet hours', () => {
    const records = [record('1', 'user-1', 'paid_out', '2026-12-16T12:00:00')];
    const opts = { ownerId: 'user-1', now: NOW };
    expect(
      buildPayoutDigest(records, prefs({ digestFrequency: 'off' }), opts)
        .suppressionReason,
    ).toBe('not_opted_in');
    expect(
      buildPayoutDigest(records, prefs({ unsubscribed: true }), opts)
        .suppressionReason,
    ).toBe('unsubscribed');
    expect(
      buildPayoutDigest(
        records,
        prefs({
          quietHours: { enabled: true, start: '11:00', end: '13:00' },
        }),
        opts,
      ).suppressionReason,
    ).toBe('quiet_hours');
  });

  it('clamps the window and rejects absolute details links', () => {
    const digest = buildPayoutDigest(
      [record('1', 'user-1', 'failed', '2026-12-16T12:00:00')],
      prefs(),
      {
        ownerId: 'user-1',
        now: NOW,
        windowDays: 10000,
        detailsPath: 'https://evil.example/payouts',
      },
    );
    expect(digest.detailsPath).toBe('/payouts');
    expect(
      new Date(digest.windowEnd).getTime() -
        new Date(digest.windowStart).getTime(),
    ).toBe(90 * 24 * 60 * 60 * 1000);
  });
});

describe('delivery metrics (#457)', () => {
  it('emits only bounded labels, never sensitive values', () => {
    const emitted: unknown[] = [];
    const metric = recordDeliveryOutcome(
      {
        channel: 'email',
        outcome: 'failed',
        reason: 'provider_error',
        attempt: 2,
        address: 'secret@example.com',
        message: 'Your payout of 999.00 failed',
        providerCredential: 'sk-live-secret',
      },
      (m) => emitted.push(m),
    );
    expect(metric).toEqual({
      channel: 'email',
      outcome: 'failed',
      reason: 'provider_error',
      attempt: 2,
    });
    const serialized = JSON.stringify(emitted);
    expect(serialized).not.toContain('secret@example.com');
    expect(serialized).not.toContain('999.00');
    expect(serialized).not.toContain('sk-live-secret');
  });

  it('bounds unknown labels and aggregates every outcome', () => {
    const aggregator = new DeliveryMetricsAggregator();
    aggregator.record({ channel: 'sms-12345', outcome: 'accepted' });
    aggregator.record({ channel: 'push', outcome: 'retried', attempt: 99 });
    aggregator.record({
      channel: 'push',
      outcome: 'suppressed',
      reason: 'quiet_hours',
    });
    expect(aggregator.total()).toBe(3);
    expect(aggregator.total('suppressed')).toBe(1);
    expect(aggregator.snapshot()).toContainEqual(
      expect.objectContaining({ channel: 'unknown', outcome: 'accepted' }),
    );
  });
});

describe('preferences and quiet hours (#458)', () => {
  it('handles overnight quiet hours', () => {
    const quiet = { enabled: true, start: '22:00', end: '07:00' };
    expect(isInQuietHours(quiet, new Date('2026-12-17T23:30:00'))).toBe(true);
    expect(isInQuietHours(quiet, new Date('2026-12-17T06:30:00'))).toBe(true);
    expect(isInQuietHours(quiet, new Date('2026-12-17T12:00:00'))).toBe(false);
  });

  it('validates quiet hours and digest channel requirements', () => {
    expect(
      validateNotificationPreferences(
        prefs({ quietHours: { enabled: true, start: '22:00', end: '22:00' } }),
      ),
    ).toContain('Quiet hours start and end must be different times.');
    expect(
      validateNotificationPreferences(
        prefs({ channels: { in_app: false, email: false, push: true } }),
      ).length,
    ).toBeGreaterThan(0);
  });

  it('parses persisted preferences defensively', () => {
    expect(parseNotificationPreferences('not json').digestFrequency).toBe('off');
    expect(
      parseNotificationPreferences(
        JSON.stringify({ digestFrequency: 'daily', quietHours: { start: '99:99' } }),
      ).quietHours.start,
    ).toBe(DEFAULT_NOTIFICATION_PREFERENCES.quietHours.start);
  });
});

describe('push subscription status (#459)', () => {
  it('only claims enabled for a granted, subscribed device', () => {
    expect(
      derivePushStatus({
        supported: true,
        permission: 'granted',
        hasSubscription: true,
      }).enabled,
    ).toBe(true);
    for (const state of [
      { supported: false, permission: 'unsupported' as const, hasSubscription: false },
      { supported: true, permission: 'denied' as const, hasSubscription: true },
      { supported: true, permission: 'granted' as const, hasSubscription: false },
      { supported: true, permission: 'default' as const, hasSubscription: false },
      {
        supported: true,
        permission: 'granted' as const,
        hasSubscription: true,
        providerError: true,
      },
    ]) {
      expect(derivePushStatus(state).enabled).toBe(false);
      expect(derivePushStatus(state).recoveryActions.length).toBeGreaterThan(0);
    }
  });

  it('reflects permission changes and probe failures', async () => {
    let permission: 'default' | 'granted' = 'default';
    const env = {
      notificationPermission: () => permission,
      getSubscription: async () => permission === 'granted',
    };
    expect((await probePushStatus(env)).kind).toBe('needs_permission');
    permission = 'granted';
    expect((await probePushStatus(env)).kind).toBe('subscribed');
    const failed = await probePushStatus({
      notificationPermission: () => 'granted' as const,
      getSubscription: async () => {
        throw new Error('provider down');
      },
    });
    expect(failed.kind).toBe('provider_error');
    expect(failed.enabled).toBe(false);
  });
});
