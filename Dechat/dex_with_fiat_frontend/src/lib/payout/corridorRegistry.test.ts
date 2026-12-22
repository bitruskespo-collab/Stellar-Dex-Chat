import { describe, expect, it } from 'vitest';
import corridorRegistryFixture from './__fixtures__/corridorRegistry.v1.json';
import {
  CORRIDOR_REGISTRY,
  corridorRegistrySchema,
  resolveCorridor,
} from './corridorRegistry';

describe('corridorRegistry', () => {
  it('validates the versioned schema fixture', () => {
    expect(corridorRegistrySchema.parse(corridorRegistryFixture)).toEqual(
      CORRIDOR_REGISTRY,
    );
  });

  it('resolves an enabled corridor with its provider and required fields', () => {
    const result = resolveCorridor({
      country: 'NG',
      currency: 'ngn',
      payoutMethod: 'bank_transfer',
    });

    expect(result).toMatchObject({
      ok: true,
      corridor: {
        id: 'nigeria-ngn-bank-transfer',
        country: { code: 'NG' },
        fiatCurrency: { code: 'NGN', minorUnits: 2 },
      },
      payoutMethod: {
        id: 'bank_transfer',
        provider: 'paystack',
        requiredBeneficiaryFields: ['name', 'account_number', 'bank_code'],
      },
    });
  });

  it('rejects unsupported country/currency combinations', () => {
    expect(
      resolveCorridor({
        country: 'ghana',
        currency: 'NGN',
        payoutMethod: 'bank_transfer',
      }),
    ).toMatchObject({
      ok: false,
      reason: 'unsupported_country',
    });

    expect(
      resolveCorridor({
        country: 'nigeria',
        currency: 'GHS',
        payoutMethod: 'bank_transfer',
      }),
    ).toMatchObject({
      ok: false,
      reason: 'unsupported_currency',
    });
  });

  it('rejects unsupported payout methods', () => {
    expect(
      resolveCorridor({
        country: 'nigeria',
        currency: 'NGN',
        payoutMethod: 'mobile_money',
      }),
    ).toMatchObject({
      ok: false,
      reason: 'unsupported_payout_method',
    });
  });
});
