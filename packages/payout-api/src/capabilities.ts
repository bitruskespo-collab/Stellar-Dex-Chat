/**
 * Payout capability resolution by destination market.
 *
 * Capabilities are derived from the provider registry so that the response
 * always reflects the currently enabled providers. Only user-safe metadata is
 * exposed; internal provider configuration (credentials, endpoints, secrets,
 * operational flags) is never included.
 */

export type PayoutMethodId = string;

export interface PayoutProvider {
  id: string;
  /** Whether the provider is currently enabled for payouts. */
  enabled: boolean;
  /** Destination markets (ISO 3166-1 alpha-2) this provider can pay out to. */
  supportedMarkets: readonly string[];
  /** Payout methods offered by this provider. */
  methods: readonly PayoutMethodId[];
  /** Optional user-facing display name. */
  displayName?: string;
  /** Optional user-facing description. */
  description?: string;
  /** Internal/operational fields that must never be exposed. */
  [internalKey: string]: unknown;
}

export interface PayoutMethodCapability {
  method: PayoutMethodId;
  providerId: string;
  displayName?: string;
  description?: string;
}

export type PayoutCapabilitiesResponse =
  | {
      supported: true;
      market: string;
      methods: PayoutMethodCapability[];
    }
  | {
      supported: false;
      market: string;
      methods: [];
      reason: 'unsupported_market';
    };

/**
 * Normalize a destination market code to a canonical uppercase form.
 */
export function normalizeMarket(market: string): string {
  return market.trim().toUpperCase();
}

/**
 * Resolve the payout methods currently available for a destination market.
 *
 * - Disabled providers are excluded.
 * - Only user-safe capability metadata is returned.
 * - Unsupported markets return a typed `supported: false` response.
 */
export function getPayoutCapabilities(
  market: string,
  registry: readonly PayoutProvider[],
): PayoutCapabilitiesResponse {
  const normalizedMarket = normalizeMarket(market);

  const methods: PayoutMethodCapability[] = [];
  const seen = new Set<string>();

  for (const provider of registry) {
    if (!provider.enabled) {
      continue;
    }

    const supportsMarket = provider.supportedMarkets.some(
      (supported) => normalizeMarket(supported) === normalizedMarket,
    );

    if (!supportsMarket) {
      continue;
    }

    for (const method of provider.methods) {
      const key = `${provider.id}:${method}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);

      methods.push({
        method,
        providerId: provider.id,
        ...(provider.displayName !== undefined
          ? { displayName: provider.displayName }
          : {}),
        ...(provider.description !== undefined
          ? { description: provider.description }
          : {}),
      });
    }
  }

  if (methods.length === 0) {
    return {
      supported: false,
      market: normalizedMarket,
      methods: [],
      reason: 'unsupported_market',
    };
  }

  return {
    supported: true,
    market: normalizedMarket,
    methods,
  };
}
