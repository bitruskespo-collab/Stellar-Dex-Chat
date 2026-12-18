import { describe, expect, it } from 'vitest';

import {
  computeBeneficiaryFingerprint,
  validateQuoteForBeneficiary,
  type BeneficiaryDetails,
  type PayoutQuoteSnapshot,
} from './payoutQuoteInvalidation';

describe('payoutQuoteInvalidation', () => {
  const baseBeneficiary: BeneficiaryDetails = {
    accountNumber: '0123456789',
    bankCode: '058',
    accountName: 'Ada Lovelace',
    corridor: 'USD-NGN',
    currency: 'NGN',
  };

  it('produces identical fingerprints regardless of casing or spacing', () => {
    const a = computeBeneficiaryFingerprint(baseBeneficiary);
    const b = computeBeneficiaryFingerprint({
      ...baseBeneficiary,
      accountName: '  ada   lovelace ',
      corridor: 'usd-ngn',
    });
    expect(a).toBe(b);
  });

  it('invalidates a quote when beneficiary account changes', () => {
    const quote: PayoutQuoteSnapshot = {
      quoteId: 'q-1',
      beneficiaryFingerprint: computeBeneficiaryFingerprint(baseBeneficiary),
      expiresAtMs: 10_000,
      rate: 1500,
    };

    expect(validateQuoteForBeneficiary(quote, baseBeneficiary, 5_000)).toEqual({
      valid: true,
    });

    const changed = validateQuoteForBeneficiary(
      quote,
      { ...baseBeneficiary, accountNumber: '9876543210' },
      5_000,
    );
    expect(changed).toEqual({ valid: false, reason: 'beneficiary_changed' });
  });

  it('invalidates an expired quote', () => {
    const quote: PayoutQuoteSnapshot = {
      quoteId: 'q-2',
      beneficiaryFingerprint: computeBeneficiaryFingerprint(baseBeneficiary),
      expiresAtMs: 10_000,
      rate: 1500,
    };

    expect(validateQuoteForBeneficiary(quote, baseBeneficiary, 10_000)).toEqual(
      { valid: false, reason: 'quote_expired' },
    );
  });
});
