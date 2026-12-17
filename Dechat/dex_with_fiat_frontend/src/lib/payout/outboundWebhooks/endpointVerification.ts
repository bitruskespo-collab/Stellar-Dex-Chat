import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Endpoint ownership verification (#475).
 *
 * A subscription endpoint stays inactive until it answers a challenge: we
 * POST `{ "type": "webhook.endpoint_challenge", "token": "..." }` and the
 * endpoint must respond 2xx with the same token in the JSON body
 * (`{ "token": "..." }`). Challenges are single-use, expire quickly, are
 * stored only as SHA-256 hashes, and redirects are never followed — a 3xx
 * response fails verification instead of bouncing payout data elsewhere.
 */

export const DEFAULT_CHALLENGE_TTL_MS = 15 * 60 * 1000;

export type EndpointUrlError =
  | 'invalid_url'
  | 'insecure_scheme'
  | 'credentials_in_url'
  | 'private_or_reserved_host'
  | 'blocked_hostname';

export interface EndpointUrlPolicy {
  /** Permit http:// loopback endpoints (local development / fake endpoints). */
  allowInsecureLoopback?: boolean;
}

function isPrivateIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p))) {
    return false;
  }
  const [a, b] = parts.map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) || // link-local / cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    a >= 224 // multicast / reserved
  );
}

function isPrivateIp(host: string): boolean {
  const normalized = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (isPrivateIpv4(normalized)) return true;
  if (normalized === '::1' || normalized === '::') return true;
  if (/^fe[89ab]/.test(normalized)) return true; // link-local fe80::/10
  if (/^f[cd]/.test(normalized)) return true; // unique-local fc00::/7
  const mapped = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  return mapped ? isPrivateIpv4(mapped[1]) : false;
}

function isLoopbackHost(host: string): boolean {
  const normalized = host.toLowerCase().replace(/^\[|\]$/g, '');
  return (
    normalized === 'localhost' ||
    normalized === '::1' ||
    /^127\.\d+\.\d+\.\d+$/.test(normalized)
  );
}

export function validateWebhookEndpointUrl(
  rawUrl: string,
  policy: EndpointUrlPolicy = {},
): { ok: true; url: URL } | { ok: false; error: EndpointUrlError } {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return { ok: false, error: 'invalid_url' };
  }
  if (url.username || url.password) {
    return { ok: false, error: 'credentials_in_url' };
  }
  const host = url.hostname.toLowerCase();
  const loopback = isLoopbackHost(host);
  if (url.protocol !== 'https:') {
    if (!(policy.allowInsecureLoopback && loopback && url.protocol === 'http:')) {
      return { ok: false, error: 'insecure_scheme' };
    }
  }
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    if (!(policy.allowInsecureLoopback && loopback)) {
      return { ok: false, error: 'blocked_hostname' };
    }
  }
  if (isPrivateIp(host) && !(policy.allowInsecureLoopback && loopback)) {
    return { ok: false, error: 'private_or_reserved_host' };
  }
  return { ok: true, url };
}

/**
 * DNS-rebinding guard: every resolved address must be public. The resolver
 * is injected so delivery workers can use the platform resolver and tests can
 * stay offline; callers should re-check at delivery time, not only at setup.
 */
export async function validateResolvedEndpointHost(
  hostname: string,
  resolve: (hostname: string) => Promise<string[]>,
  policy: EndpointUrlPolicy = {},
): Promise<{ ok: true } | { ok: false; error: EndpointUrlError }> {
  if (policy.allowInsecureLoopback && isLoopbackHost(hostname)) {
    return { ok: true };
  }
  const addresses = await resolve(hostname);
  if (addresses.length === 0) return { ok: false, error: 'invalid_url' };
  if (addresses.some((address) => isPrivateIp(address))) {
    return { ok: false, error: 'private_or_reserved_host' };
  }
  return { ok: true };
}

export interface EndpointChallenge {
  subscriptionId: string;
  tokenHash: string;
  expiresAt: number;
  consumedAt?: number;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Issues a challenge; the plaintext token is returned once, never stored. */
export function issueEndpointChallenge(
  subscriptionId: string,
  nowMs: number,
  ttlMs: number = DEFAULT_CHALLENGE_TTL_MS,
): { token: string; challenge: EndpointChallenge } {
  const token = `whc_${randomBytes(24).toString('hex')}`;
  return {
    token,
    challenge: {
      subscriptionId,
      tokenHash: hashToken(token),
      expiresAt: nowMs + ttlMs,
    },
  };
}

export type ChallengeCheck =
  | { ok: true }
  | { ok: false; error: 'expired' | 'already_used' | 'token_mismatch' };

/** Consumes the challenge on success; replays always fail. */
export function consumeEndpointChallenge(
  challenge: EndpointChallenge,
  presentedToken: string,
  nowMs: number,
): ChallengeCheck {
  if (challenge.consumedAt !== undefined) {
    return { ok: false, error: 'already_used' };
  }
  if (nowMs > challenge.expiresAt) return { ok: false, error: 'expired' };
  const expected = Buffer.from(challenge.tokenHash, 'hex');
  const presented = Buffer.from(hashToken(presentedToken), 'hex');
  if (
    presented.length !== expected.length ||
    !timingSafeEqual(presented, expected)
  ) {
    return { ok: false, error: 'token_mismatch' };
  }
  challenge.consumedAt = nowMs;
  return { ok: true };
}

export interface ChallengeTransportResponse {
  status: number;
  body: string;
}

export type ChallengeTransport = (request: {
  url: string;
  body: string;
  headers: Record<string, string>;
}) => Promise<ChallengeTransportResponse>;

/**
 * Sends the challenge without following redirects: any 3xx (or non-2xx, or a
 * body that does not echo the token) leaves the endpoint inactive.
 */
export async function runEndpointChallenge(options: {
  url: string;
  token: string;
  transport: ChallengeTransport;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const body = JSON.stringify({
    type: 'webhook.endpoint_challenge',
    token: options.token,
  });
  let response: ChallengeTransportResponse;
  try {
    response = await options.transport({
      url: options.url,
      body,
      headers: { 'content-type': 'application/json' },
    });
  } catch {
    return { ok: false, error: 'endpoint_unreachable' };
  }
  if (response.status >= 300 && response.status < 400) {
    return { ok: false, error: 'redirect_not_followed' };
  }
  if (response.status < 200 || response.status >= 300) {
    return { ok: false, error: `endpoint_status_${response.status}` };
  }
  try {
    const parsed = JSON.parse(response.body) as { token?: unknown };
    if (parsed.token !== options.token) {
      return { ok: false, error: 'token_mismatch' };
    }
  } catch {
    return { ok: false, error: 'token_mismatch' };
  }
  return { ok: true };
}
