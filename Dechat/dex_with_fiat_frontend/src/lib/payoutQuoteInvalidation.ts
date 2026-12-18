export interface BeneficiaryDetails {
  accountNumber: string;
  bankCode: string;
  accountName: string;
  corridor: string;
  currency: string;
}

export interface PayoutQuoteSnapshot {
  quoteId: string;
  beneficiaryFingerprint: string;
  expiresAtMs: number;
  rate: number;
}

export type QuoteValidationResult =
  | { valid: true }
  | { valid: false; reason: 'beneficiary_changed' | 'quote_expired' };

function normalizeField(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function computeBeneficiaryFingerprint(
  beneficiary: BeneficiaryDetails,
): string {
  return [
    normalizeField(beneficiary.corridor),
    normalizeField(beneficiary.currency),
    normalizeField(beneficiary.bankCode),
    beneficiary.accountNumber.replace(/\s+/g, '').trim(),
    normalizeField(beneficiary.accountName),
  ].join('|');
}

export function validateQuoteForBeneficiary(
  quote: PayoutQuoteSnapshot,
  beneficiary: BeneficiaryDetails,
  nowMs: number = Date.now(),
): QuoteValidationResult {
  if (nowMs >= quote.expiresAtMs) {
    return { valid: false, reason: 'quote_expired' };
  }
  const currentFingerprint = computeBeneficiaryFingerprint(beneficiary);
  if (currentFingerprint !== quote.beneficiaryFingerprint) {
    return { valid: false, reason: 'beneficiary_changed' };
  }
  return { valid: true };
}
