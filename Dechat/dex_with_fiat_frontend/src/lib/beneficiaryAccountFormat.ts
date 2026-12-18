export type AccountMarket = 'NGN' | 'GHS' | 'KES' | 'GBP' | 'EUR' | 'USD';

function stripSeparators(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase();
}

export function formatBeneficiaryAccount(
  rawIdentifier: string,
  market: AccountMarket,
): string {
  const clean = stripSeparators(rawIdentifier);
  if (!clean) {
    return '';
  }

  switch (market) {
    case 'NGN':
      return clean.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3');
    case 'GBP':
      return clean.replace(/^(\d{4})(\d{4})$/, '$1 $2');
    case 'EUR':
      return clean.replace(/(.{4})(?=.)/g, '$1 ');
    case 'GHS':
    case 'KES':
    case 'USD':
      return clean.replace(/(.{4})(?=.)/g, '$1-');
  }
}

export function maskBeneficiaryAccount(
  rawIdentifier: string,
  visibleTail: number = 4,
): string {
  const clean = stripSeparators(rawIdentifier);
  if (!clean) {
    return '';
  }
  const tailLen = Math.max(0, Math.min(visibleTail, clean.length));
  const maskedCount = clean.length - tailLen;
  return `${'*'.repeat(maskedCount)}${clean.slice(maskedCount)}`;
}
