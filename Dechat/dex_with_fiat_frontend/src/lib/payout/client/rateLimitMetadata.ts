/**
 * Bounded rate-limit metadata for API integrators (#470).
 *
 * Stable header semantics without exposing internal quota implementation:
 * values are integers, clamped to documented bounds, and identical in shape
 * for throttled and non-throttled responses. `Retry-After` is present only
 * when throttled.
 */

export interface RateLimitMetadata {
  /** Request budget for the current window. Bounded to [0, 100000]. */
  limit: number;
  /** Budget left in the current window. Bounded to [0, limit]. */
  remaining: number;
  /** Unix epoch seconds when the window resets. */
  resetAt: number;
  /** Seconds to wait before retrying; only when throttled. Bounded to [1, 3600]. */
  retryAfterSeconds?: number;
}

export const RATE_LIMIT_HEADERS = {
  limit: 'X-RateLimit-Limit',
  remaining: 'X-RateLimit-Remaining',
  reset: 'X-RateLimit-Reset',
  retryAfter: 'Retry-After',
} as const;

const clampInt = (value: number, min: number, max: number) =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, Math.floor(value))) : min;

/** Normalizes raw limiter output into bounded, integrator-safe metadata. */
export function boundRateLimitMetadata(input: {
  limit: number;
  remaining: number;
  resetAtEpochSeconds: number;
  retryAfterSeconds?: number;
}): RateLimitMetadata {
  const limit = clampInt(input.limit, 0, 100_000);
  const metadata: RateLimitMetadata = {
    limit,
    remaining: clampInt(input.remaining, 0, limit),
    resetAt: clampInt(input.resetAtEpochSeconds, 0, Number.MAX_SAFE_INTEGER),
  };
  if (input.retryAfterSeconds !== undefined) {
    metadata.retryAfterSeconds = clampInt(input.retryAfterSeconds, 1, 3600);
  }
  return metadata;
}

export function rateLimitHeaders(metadata: RateLimitMetadata): Record<string, string> {
  const bounded = boundRateLimitMetadata({
    limit: metadata.limit,
    remaining: metadata.remaining,
    resetAtEpochSeconds: metadata.resetAt,
    retryAfterSeconds: metadata.retryAfterSeconds,
  });
  const headers: Record<string, string> = {
    [RATE_LIMIT_HEADERS.limit]: String(bounded.limit),
    [RATE_LIMIT_HEADERS.remaining]: String(bounded.remaining),
    [RATE_LIMIT_HEADERS.reset]: String(bounded.resetAt),
  };
  if (bounded.retryAfterSeconds !== undefined) {
    headers[RATE_LIMIT_HEADERS.retryAfter] = String(bounded.retryAfterSeconds);
  }
  return headers;
}

/** Parses metadata from response headers; null when absent or malformed. */
export function parseRateLimitHeaders(
  headers: Pick<Headers, 'get'>,
): RateLimitMetadata | null {
  const limit = headers.get(RATE_LIMIT_HEADERS.limit);
  const remaining = headers.get(RATE_LIMIT_HEADERS.remaining);
  const reset = headers.get(RATE_LIMIT_HEADERS.reset);
  if (limit === null || remaining === null || reset === null) return null;
  const parsed = [limit, remaining, reset].map((v) => Number(v));
  if (parsed.some((v) => !Number.isFinite(v) || v < 0)) return null;
  const retryAfter = headers.get(RATE_LIMIT_HEADERS.retryAfter);
  return boundRateLimitMetadata({
    limit: parsed[0],
    remaining: parsed[1],
    resetAtEpochSeconds: parsed[2],
    retryAfterSeconds:
      retryAfter === null ? undefined : Number(retryAfter),
  });
}
