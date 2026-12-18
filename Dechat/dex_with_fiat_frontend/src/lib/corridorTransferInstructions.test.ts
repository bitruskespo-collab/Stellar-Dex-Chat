import { describe, expect, it } from 'vitest';

import { generateCorridorTransferInstructions } from './corridorTransferInstructions';

describe('corridorTransferInstructions', () => {
  it('generates corridor-specific rail and prefixed reference', () => {
    const result = generateCorridorTransferInstructions({
      corridor: 'NGN',
      referenceCode: 'ord-404',
      amount: 25000,
      recipientName: 'Test Merchant',
    });

    expect(result.rail).toBe('NIP Instant Transfer');
    expect(result.reference).toBe('NGN-ORD-404');
    expect(result.steps).toHaveLength(3);
    expect(result.steps[2]).toContain('NGN-ORD-404');
  });

  it('rejects non-positive amounts and empty reference codes', () => {
    expect(() =>
      generateCorridorTransferInstructions({
        corridor: 'GBP',
        referenceCode: 'abc',
        amount: 0,
        recipientName: 'Merchant',
      }),
    ).toThrow('Transfer amount must be positive');

    expect(() =>
      generateCorridorTransferInstructions({
        corridor: 'EUR',
        referenceCode: '   ',
        amount: 100,
        recipientName: 'Merchant',
      }),
    ).toThrow('Reference code is required');
  });
});
