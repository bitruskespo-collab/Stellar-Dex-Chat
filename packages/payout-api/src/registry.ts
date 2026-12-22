export type PayoutMethodId = string;

export interface PayoutProvider {
  id: PayoutMethodId;
  displayName: string;
  enabled: boolean;
  /** ISO 3166-1 alpha-2 destination markets this provider can pay out to. */
  supportedMarkets: string[];
  /** User-safe capability metadata only. */
  capabilities: {
    minAmount?: number;
    maxAmount?: number;
    currency?: string;
    estimatedSettlement?: string;
  };
}

export interface PayoutMethodCapability {
  id: PayoutMethodId;
  displayName: string;
  capabilities: PayoutProvider['capabilities'];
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
      reason: 'unsupported_market';
      methods: [];
    };

const registry: PayoutProvider[] = [];

export function registerPayoutProvider(provider: PayoutProvider): void {
  const existing = registry.findIndex((p) => p.id === provider.id);
  if (existing >= 0) {
    registry[existing] = provider;
  } else {
    registry.push(provider);
  }
}

export function getPayoutProviders(): readonly PayoutProvider[] {
  return registry;
}

function normalizeMarket(market: string): string {
  return market.trim().toUpperCase();
}

/**
 * Derive the payout methods currently enabled for a destination market from
 * the provider registry. Disabled providers are excluded and only user-safe
 * capability metadata is returned.
 */
export function getSupportedPayoutMethods(
  market: string,
): PayoutCapabilitiesResponse {
  const normalized = normalizeMarket(market);

  if (!normalized) {
    return {
      supported: false,
      market: normalized,
      reason: 'unsupported_market',
      methods: [],
    };
  }

  const methods: PayoutMethodCapability[] = registry
    .filter(
      (provider) =>
        provider.enabled &&
        provider.supportedMarkets.some(
          (m) => normalizeMarket(m) === normalized,
        ),
    )
    .map((provider) => ({
      id: provider.id,
      displayName: provider.displayName,
      capabilities: { ...provider.capabilities },
    }));

  if (methods.length === 0) {
    return {
      supported: false,
      market: normalized,
      reason: 'unsupported_market',
      methods: [],
    };
  }

  return {
    supported: true,
    market: normalized,
    methods,
  };
}
