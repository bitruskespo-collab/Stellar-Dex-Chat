import { describe, expect, it } from 'vitest';

import {
  formatBeneficiaryAccount,
  maskBeneficiaryAccount,
} from './beneficiaryAccountFormat';

describe('beneficiaryAccountFormat', () => {
  it('formats NGN 10-digit NUBAN and EUR IBAN cleanly', () => {
    expect(formatBeneficiaryAccount('0123456789', 'NGN')).toBe('012-345-6789');
    expect(formatBeneficiaryAccount('de89370400440532013000', 'EUR')).toBe(
      'DE89 3704 0044 0532 0130 00',
    );
    expect(formatBeneficiaryAccount('12345678', 'GBP')).toBe('1234 5678');
  });

  it('masks beneficiary accounts while preserving the last 4 characters', () => {
    expect(maskBeneficiaryAccount('0123-456-789')).toBe('******6789');
    expect(maskBeneficiaryAccount('')).toBe('');
  });
});
