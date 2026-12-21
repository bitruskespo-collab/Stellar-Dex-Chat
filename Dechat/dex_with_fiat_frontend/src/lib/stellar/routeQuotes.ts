import { parseSwapQuote, type SwapQuote } from './swapQuoteContract';

export interface RouteQuoteProvider {
  name: string;
  getQuote(input: {
    source: string;
    destination: string;
    amount: string;
    signal?: AbortSignal;
  }): Promise<unknown>;
}

export interface ComparableRouteQuote extends SwapQuote {
  provider: string;
  quotedAt: string;
}

export async function withTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await operation(controller.signal);
  } finally {
    clearTimeout(timeout);
  }
}

export async function getComparableRouteQuotes(
  providers: readonly RouteQuoteProvider[],
  input: { source: string; destination: string; amount: string },
  options: { timeoutMs?: number; nowMs?: number } = {},
): Promise<ComparableRouteQuote[]> {
  const timeoutMs = options.timeoutMs ?? 5_000;
  const nowMs = options.nowMs ?? Date.now();
  const results = await Promise.allSettled(
    providers.map(async (provider) =>
      withTimeout(
        async (signal) => {
          const quote = await provider.getQuote({ ...input, signal });
          const parsed = parseSwapQuote(quote, undefined, nowMs);
          const record = quote as Record<string, unknown>;
          const quotedAt =
            typeof record.quotedAt === 'string' ? record.quotedAt : new Date(nowMs).toISOString();
          return { ...parsed, provider: provider.name, quotedAt } satisfies ComparableRouteQuote;
        },
        timeoutMs,
      ),
    ),
  );

  return results
    .filter((result): result is PromiseFulfilledResult<ComparableRouteQuote> => result.status === 'fulfilled')
    .map((result) => result.value)
    .filter((quote) => Date.parse(quote.expiresAt) > nowMs)
    .sort((a, b) =>
      Number(b.expectedOutput) - Number(a.expectedOutput) ||
      a.provider.localeCompare(b.provider) ||
      a.quotedAt.localeCompare(b.quotedAt),
    );
}
