import { describe, expect, it } from 'vitest';

import {
  DEFAULT_FALLBACK_ROUTE,
  validateNotificationDeepLink,
} from './notificationDeepLinkPolicy';

describe('notificationDeepLinkPolicy', () => {
  const origin = 'https://app.dechat.example';

  it('allows relative and same-origin allowlisted routes', () => {
    expect(validateNotificationDeepLink('/payouts/123?tab=receipt', origin)).toEqual({
      allowed: true,
      resolvedPath: '/payouts/123?tab=receipt',
    });

    expect(
      validateNotificationDeepLink(`${origin}/workspaces/ws-1`, origin),
    ).toEqual({
      allowed: true,
      resolvedPath: '/workspaces/ws-1',
    });
  });

  it('blocks external origins, protocol-relative URLs, and javascript schemes', () => {
    expect(
      validateNotificationDeepLink('https://evil.example/payouts/1', origin),
    ).toEqual({
      allowed: false,
      resolvedPath: DEFAULT_FALLBACK_ROUTE,
      reason: 'cross_origin',
    });

    expect(validateNotificationDeepLink('//evil.example/payouts', origin)).toEqual({
      allowed: false,
      resolvedPath: DEFAULT_FALLBACK_ROUTE,
      reason: 'invalid_url',
    });

    expect(validateNotificationDeepLink('javascript:alert(1)', origin)).toEqual({
      allowed: false,
      resolvedPath: DEFAULT_FALLBACK_ROUTE,
      reason: 'invalid_url',
    });
  });

  it('blocks paths outside the allowlist', () => {
    expect(validateNotificationDeepLink('/admin/internal', origin)).toEqual({
      allowed: false,
      resolvedPath: DEFAULT_FALLBACK_ROUTE,
      reason: 'disallowed_route',
    });
  });
});
