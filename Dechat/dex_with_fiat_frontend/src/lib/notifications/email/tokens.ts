import 'server-only';
import crypto from 'crypto';

/**
 * Shared opaque-token primitives for email verification (#454) and
 * unsubscribe (#455). Raw tokens are shown to the user exactly once (in the
 * email link); only a SHA-256 hash is stored, so a database leak does not
 * yield usable tokens.
 */

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isPlausibleEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email));
}
