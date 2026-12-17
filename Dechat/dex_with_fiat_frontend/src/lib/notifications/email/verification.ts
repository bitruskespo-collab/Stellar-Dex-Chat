import 'server-only';
import {
  generateOpaqueToken,
  hashToken,
  isPlausibleEmail,
  normalizeEmail,
} from './tokens';

/**
 * Email ownership verification (#454).
 *
 * Account-specific payout notices may only be sent to a verified address.
 * Tokens are single-use, time-bounded, stored hashed, and scoped to the
 * intended account and address: changing the address invalidates any
 * outstanding token and any prior verification for the new address.
 */

export const VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

interface VerificationRecord {
  accountId: string;
  email: string; // normalized
  tokenHash: string;
  expiresAt: number;
  consumedAt: number | null;
}

export type VerificationFailure =
  | 'unknown_token'
  | 'expired'
  | 'already_used'
  | 'scope_mismatch';

export type VerificationResult =
  | { ok: true; accountId: string; email: string }
  | { ok: false; reason: VerificationFailure };

export class EmailVerificationService {
  private readonly records = new Map<string, VerificationRecord>();
  /** accountId -> verified normalized email */
  private readonly verified = new Map<string, string>();
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  /**
   * Issue a token for (accountId, email). Any previous outstanding token
   * for the account is invalidated, so an address change cannot leave a
   * usable token for the old address. Returns the raw token to embed in
   * the verification email; it is never stored.
   */
  issue(accountId: string, email: string): { token: string; expiresAt: number } {
    const normalized = normalizeEmail(email);
    if (!isPlausibleEmail(normalized)) {
      throw new Error('Cannot verify an implausible email address');
    }
    this.invalidateOutstanding(accountId);
    const token = generateOpaqueToken();
    const expiresAt = this.now() + VERIFICATION_TOKEN_TTL_MS;
    this.records.set(hashToken(token), {
      accountId,
      email: normalized,
      tokenHash: hashToken(token),
      expiresAt,
      consumedAt: null,
    });
    return { token, expiresAt };
  }

  verify(
    token: string,
    expectedAccountId: string,
    expectedEmail: string,
  ): VerificationResult {
    const record = this.records.get(hashToken(token));
    if (!record) return { ok: false, reason: 'unknown_token' };
    if (record.consumedAt !== null) return { ok: false, reason: 'already_used' };
    if (this.now() > record.expiresAt) return { ok: false, reason: 'expired' };
    if (
      record.accountId !== expectedAccountId ||
      record.email !== normalizeEmail(expectedEmail)
    ) {
      return { ok: false, reason: 'scope_mismatch' };
    }
    record.consumedAt = this.now(); // single-use: replay is denied
    this.verified.set(record.accountId, record.email);
    return { ok: true, accountId: record.accountId, email: record.email };
  }

  /** Address change: drop verification and outstanding tokens. */
  onAddressChanged(accountId: string): void {
    this.verified.delete(accountId);
    this.invalidateOutstanding(accountId);
  }

  isVerified(accountId: string, email: string): boolean {
    return this.verified.get(accountId) === normalizeEmail(email);
  }

  /** Gate for account-specific payout notices. */
  canReceivePayoutNotices(accountId: string, email: string): boolean {
    return this.isVerified(accountId, email);
  }

  private invalidateOutstanding(accountId: string): void {
    for (const [hash, record] of this.records) {
      if (record.accountId === accountId && record.consumedAt === null) {
        this.records.delete(hash);
      }
    }
  }
}
