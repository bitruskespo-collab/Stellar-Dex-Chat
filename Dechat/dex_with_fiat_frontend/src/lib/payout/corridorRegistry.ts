import { z } from 'zod';
import corridorRegistryFixture from './__fixtures__/corridorRegistry.v1.json';

const beneficiaryFieldSchema = z.enum(['name', 'account_number', 'bank_code']);

const payoutMethodSchema = z
  .object({
    id: z.enum(['bank_transfer']),
    provider: z.enum(['paystack', 'fake']),
    requiredBeneficiaryFields: z.array(beneficiaryFieldSchema).min(1),
  })
  .strict()
  .superRefine((method, ctx) => {
    if (
      new Set(method.requiredBeneficiaryFields).size !==
      method.requiredBeneficiaryFields.length
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'Required beneficiary fields must be unique',
        path: ['requiredBeneficiaryFields'],
      });
    }
  });

const corridorSchema = z
  .object({
    id: z.string().min(1).max(100),
    enabled: z.boolean(),
    country: z
      .object({
        code: z.string().regex(/^[A-Z]{2}$/),
        name: z.string().min(1).max(100),
        aliases: z.array(z.string().regex(/^[a-z0-9-]+$/)).min(1),
      })
      .strict()
      .superRefine((country, ctx) => {
        const aliases = new Set(country.aliases);
        if (aliases.size !== country.aliases.length) {
          ctx.addIssue({
            code: 'custom',
            message: 'Country aliases must be unique',
            path: ['aliases'],
          });
        }
        if (!aliases.has(country.code.toLowerCase())) {
          ctx.addIssue({
            code: 'custom',
            message: 'Country aliases must include the lower-case ISO code',
            path: ['aliases'],
          });
        }
      }),
    fiatCurrency: z
      .object({
        code: z.string().regex(/^[A-Z]{3}$/),
        minorUnits: z.number().int().min(0).max(18),
      })
      .strict(),
    payoutMethods: z.array(payoutMethodSchema).min(1),
  })
  .strict()
  .superRefine((corridor, ctx) => {
    const methodIds = corridor.payoutMethods.map((method) => method.id);
    if (new Set(methodIds).size !== methodIds.length) {
      ctx.addIssue({
        code: 'custom',
        message: 'Payout method ids must be unique within a corridor',
        path: ['payoutMethods'],
      });
    }
  });

export const corridorRegistrySchema = z
  .object({
    schemaVersion: z.literal('v1'),
    corridors: z.array(corridorSchema).min(1),
  })
  .strict()
  .superRefine((registry, ctx) => {
    const corridorIds = registry.corridors.map((corridor) => corridor.id);
    if (new Set(corridorIds).size !== corridorIds.length) {
      ctx.addIssue({
        code: 'custom',
        message: 'Corridor ids must be unique',
        path: ['corridors'],
      });
    }

    const combinations = registry.corridors
      .filter((corridor) => corridor.enabled)
      .flatMap((corridor) =>
        corridor.payoutMethods.map(
          (method) =>
            `${corridor.country.code}:${corridor.fiatCurrency.code}:${method.id}`,
        ),
      );
    if (new Set(combinations).size !== combinations.length) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Enabled country/currency/payout-method combinations must be unique',
        path: ['corridors'],
      });
    }
  });

export type CorridorRegistry = z.infer<typeof corridorRegistrySchema>;
export type CorridorConfig = CorridorRegistry['corridors'][number];
export type PayoutMethodConfig = CorridorConfig['payoutMethods'][number];

export const CORRIDOR_REGISTRY = corridorRegistrySchema.parse(
  corridorRegistryFixture,
);

export type CorridorResolution =
  | {
      ok: true;
      corridor: CorridorConfig;
      payoutMethod: PayoutMethodConfig;
    }
  | {
      ok: false;
      reason:
        | 'unsupported_country'
        | 'unsupported_currency'
        | 'unsupported_combination'
        | 'unsupported_payout_method'
        | 'disabled_corridor';
      message: string;
    };

function normalizeCountry(country: string): string {
  return country.trim().toLowerCase();
}

function normalizeCurrency(currency: string): string {
  return currency.trim().toUpperCase();
}

function normalizePayoutMethod(payoutMethod: string): string {
  return payoutMethod.trim().toLowerCase();
}

/**
 * Resolve one exact, enabled country/currency/payout-method combination.
 * Callers must resolve the corridor before invoking quote or payout logic.
 */
export function resolveCorridor(input: {
  country: string;
  currency: string;
  payoutMethod: string;
}): CorridorResolution {
  const country = normalizeCountry(input.country);
  const currency = normalizeCurrency(input.currency);
  const payoutMethod = normalizePayoutMethod(input.payoutMethod);

  const corridor = CORRIDOR_REGISTRY.corridors.find(
    (candidate) =>
      candidate.country.aliases.includes(country) &&
      candidate.fiatCurrency.code === currency,
  );

  if (!corridor) {
    const countrySupported = CORRIDOR_REGISTRY.corridors.some((candidate) =>
      candidate.country.aliases.includes(country),
    );
    const currencySupported = CORRIDOR_REGISTRY.corridors.some(
      (candidate) => candidate.fiatCurrency.code === currency,
    );
    const reason = !countrySupported
      ? 'unsupported_country'
      : !currencySupported
        ? 'unsupported_currency'
        : 'unsupported_combination';
    return {
      ok: false,
      reason,
      message: `Unsupported payout corridor: ${input.country}/${input.currency}`,
    };
  }

  if (!corridor.enabled) {
    return {
      ok: false,
      reason: 'disabled_corridor',
      message: `The payout corridor ${corridor.id} is disabled`,
    };
  }

  const method = corridor.payoutMethods.find(
    (candidate) => candidate.id === payoutMethod,
  );
  if (!method) {
    return {
      ok: false,
      reason: 'unsupported_payout_method',
      message: `Unsupported payout method ${input.payoutMethod} for ${input.country}/${input.currency}`,
    };
  }

  return { ok: true, corridor, payoutMethod: method };
}
