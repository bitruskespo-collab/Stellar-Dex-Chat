/**
 * @fileoverview Sandbox-only access guard for payout API sandbox features.
 * Issues #480-#483.
 *
 * Rules:
 * - In production the sandbox is disabled unless PAYOUT_SANDBOX_ENABLED=true
 *   AND a matching PAYOUT_SANDBOX_TOKEN is presented (protected, not open).
 * - Outside production it is enabled for development, but if a sandbox token
 *   is configured it must still match.
 * - Live credentials are always refused (see credentialGuard, issue #106).
 * - Entered secrets are compared in memory only and never persisted/logged.
 */

import { assertSandboxSecretKey } from '../credentialGuard';

export interface SandboxEnv {
  NODE_ENV?: string;
  PAYOUT_SANDBOX_ENABLED?: string;
  PAYOUT_SANDBOX_TOKEN?: string;
}

export type SandboxAccess =
  | { allowed: true; mode: 'development' | 'protected-production' }
  | { allowed: false; status: 403 | 404; code: string; message: string };

export function isProduction(env: SandboxEnv): boolean {
  return (env.NODE_ENV ?? '').trim().toLowerCase() === 'production';
}

/** Constant-time-ish comparison; lengths leak only, never the secret. */
function secretsEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function checkSandboxAccess(
  env: SandboxEnv,
  presentedToken?: string | null,
): SandboxAccess {
  // A live key must never unlock (or be used by) the sandbox.
  if (presentedToken) assertSandboxSecretKey(presentedToken);
  if (env.PAYOUT_SANDBOX_TOKEN) assertSandboxSecretKey(env.PAYOUT_SANDBOX_TOKEN);

  const configured = env.PAYOUT_SANDBOX_TOKEN?.trim();
  const tokenOk =
    !!configured && !!presentedToken && secretsEqual(configured, presentedToken);

  if (isProduction(env)) {
    if (env.PAYOUT_SANDBOX_ENABLED !== 'true') {
      // 404: do not advertise a disabled sandbox in production.
      return {
        allowed: false,
        status: 404,
        code: 'SANDBOX_DISABLED',
        message: 'Sandbox is disabled in production.',
      };
    }
    if (!tokenOk) {
      return {
        allowed: false,
        status: 403,
        code: 'SANDBOX_FORBIDDEN',
        message: 'A valid sandbox token is required.',
      };
    }
    return { allowed: true, mode: 'protected-production' };
  }

  if (configured && !tokenOk) {
    return {
      allowed: false,
      status: 403,
      code: 'SANDBOX_FORBIDDEN',
      message: 'A valid sandbox token is required.',
    };
  }
  return { allowed: true, mode: 'development' };
}

export class SandboxDisabledError extends Error {
  readonly code = 'SANDBOX_DISABLED';
  constructor(message = 'Sandbox features are disabled in production.') {
    super(message);
    this.name = 'SandboxDisabledError';
  }
}

/** Throwing variant for library code paths (dataset reset, scenarios). */
export function assertSandboxAllowed(
  env: SandboxEnv,
  presentedToken?: string | null,
): void {
  const access = checkSandboxAccess(env, presentedToken);
  if (!access.allowed) throw new SandboxDisabledError(access.message);
}

/** Redact anything secret-shaped before it can reach a log/response. */
export function redactSecrets(value: unknown): unknown {
  if (typeof value === 'string') {
    return value
      .replace(/sk_(live|test)_[A-Za-z0-9]+/g, 'sk_$1_[redacted]')
      .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]');
  }
  if (Array.isArray(value)) return value.map(redactSecrets);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        /token|secret|api[-_]?key|authorization/i.test(k)
          ? '[redacted]'
          : redactSecrets(v),
      ]),
    );
  }
  return value;
}
