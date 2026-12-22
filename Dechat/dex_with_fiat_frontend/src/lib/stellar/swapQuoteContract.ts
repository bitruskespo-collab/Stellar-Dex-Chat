import { z } from 'zod';

export const stellarAssetSchema = z.union([
  z.literal('native'),
  z.string().regex(/^[A-Za-z0-9]{1,12}:[GCD][A-Z0-9]{55}$/),
]);

export const swapQuoteSchema = z.object({
  version: z.literal(1),
  source: stellarAssetSchema,
  destination: stellarAssetSchema,
  amount: z.string().regex(/^(?:0|[1-9]\d*)(?:\.\d+)?$/).refine(
    (amount) => Number(amount) > 0,
    'Amount must be positive',
  ),
  path: z.array(stellarAssetSchema).max(5),
  expectedOutput: z.string().regex(/^(?:0|[1-9]\d*)(?:\.\d+)?$/).refine(
    (amount) => Number(amount) > 0,
    'Expected output must be positive',
  ),
  fees: z.string().regex(/^(?:0|[1-9]\d*)(?:\.\d+)?$/),
  expiresAt: z.string().datetime(),
}).superRefine((quote, context) => {
  if (new Set(quote.path).size !== quote.path.length) {
    context.addIssue({
      code: 'custom',
      message: 'Path assets must be unique',
      path: ['path'],
    });
  }
  if (quote.path.includes(quote.source) || quote.path.includes(quote.destination)) {
    context.addIssue({
      code: 'custom',
      message: 'Path must not contain source or destination',
      path: ['path'],
    });
  }
});

export type SwapQuote = z.infer<typeof swapQuoteSchema>;

export function parseSwapQuote(
  value: unknown,
  supportedAssets?: ReadonlySet<string>,
  nowMs = Date.now(),
): SwapQuote {
  const quote = swapQuoteSchema.parse(value);
  if (Date.parse(quote.expiresAt) <= nowMs) throw new Error('Quote has expired');
  if (supportedAssets) {
    const assets = [quote.source, quote.destination, ...quote.path];
    if (assets.some((asset) => !supportedAssets.has(asset))) {
      throw new Error('Unsupported asset');
    }
  }
  return quote;
}

export function serializeSwapQuote(quote: SwapQuote): string {
  return JSON.stringify(swapQuoteSchema.parse(quote));
}
