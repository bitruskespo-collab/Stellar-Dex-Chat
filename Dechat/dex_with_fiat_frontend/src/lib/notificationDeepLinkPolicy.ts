const DEFAULT_ALLOWED_PREFIXES = [
  '/payouts',
  '/transactions',
  '/chat',
  '/settings',
  '/workspaces',
] as const;

export const DEFAULT_FALLBACK_ROUTE = '/chat';

export interface DeepLinkValidationResult {
  allowed: boolean;
  resolvedPath: string;
  reason?: 'invalid_url' | 'cross_origin' | 'disallowed_route';
}

export function validateNotificationDeepLink(
  rawTarget: string,
  appOrigin: string,
  allowedPrefixes: readonly string[] = DEFAULT_ALLOWED_PREFIXES,
): DeepLinkValidationResult {
  const trimmed = rawTarget.trim();
  if (!trimmed || trimmed.startsWith('//')) {
    return {
      allowed: false,
      resolvedPath: DEFAULT_FALLBACK_ROUTE,
      reason: 'invalid_url',
    };
  }

  let parsed: URL;
  let originUrl: URL;
  try {
    originUrl = new URL(appOrigin);
    parsed = new URL(trimmed, originUrl);
  } catch {
    return {
      allowed: false,
      resolvedPath: DEFAULT_FALLBACK_ROUTE,
      reason: 'invalid_url',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      allowed: false,
      resolvedPath: DEFAULT_FALLBACK_ROUTE,
      reason: 'invalid_url',
    };
  }

  if (parsed.origin !== originUrl.origin) {
    return {
      allowed: false,
      resolvedPath: DEFAULT_FALLBACK_ROUTE,
      reason: 'cross_origin',
    };
  }

  const normalizedPath = parsed.pathname;
  const isAllowed = allowedPrefixes.some(
    (prefix) =>
      normalizedPath === prefix || normalizedPath.startsWith(`${prefix}/`),
  );
  if (!isAllowed) {
    return {
      allowed: false,
      resolvedPath: DEFAULT_FALLBACK_ROUTE,
      reason: 'disallowed_route',
    };
  }

  return {
    allowed: true,
    resolvedPath: `${parsed.pathname}${parsed.search}${parsed.hash}`,
  };
}
