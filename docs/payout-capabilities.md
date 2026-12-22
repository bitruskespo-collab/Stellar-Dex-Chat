# Payout Capabilities by Destination Market

This document describes the typed capability response that exposes the payout methods currently enabled for a user-selected destination market.

## Overview

The capability response is derived from the provider registry. It is not hardcoded: each provider entry declares the destination markets it supports and whether it is enabled. The response filters the registry to the requested market and returns only enabled providers.

## Response shape

```ts
type PayoutCapability = {
  method: string;          // e.g. "bank_transfer", "mobile_money", "cash_pickup"
  displayName: string;     // user-facing label
  estimatedSettlement: string; // e.g. "1-2 business days"
  limits?: {
    min?: string;
    max?: string;
    currency?: string;
  };
};

type PayoutCapabilitiesResponse =
  | {
      status: "supported";
      market: string;      // ISO 3166-1 alpha-2 destination market
      methods: PayoutCapability[];
    }
  | {
      status: "unsupported";
      market: string;
      methods: [];
      reason: "market_not_supported" | "no_enabled_providers";
    };
```

## Behavior

- **Registry-derived**: Supported methods come from the provider registry entries for the requested destination market.
- **Disabled providers excluded**: Providers marked disabled are omitted from the response, even if they support the market.
- **User-safe metadata only**: The response contains only capability metadata (method, display name, settlement estimate, limits). It never includes provider credentials, API keys, internal endpoints, or operational details.
- **Unsupported markets**: If no provider supports the market, or all supporting providers are disabled, the response returns `status: "unsupported"` with an empty `methods` array and a typed `reason`.

## Operator configuration

Operators control the response through the provider registry:

- Add or remove a destination market from a provider's `supportedMarkets` list to change where it is offered.
- Set `enabled: false` on a provider to remove it from capability responses without deleting its configuration.
- Keep `displayName`, `estimatedSettlement`, and `limits` accurate; these are surfaced directly to users.

## User-visible behavior

- When a user selects a destination market, the UI shows only the payout methods returned as supported.
- If the market is unsupported, the UI shows a clear message that payouts are not currently available for that destination, rather than an empty or broken list.
- Partial provider outages: if one provider is disabled while another remains enabled for the same market, the remaining methods are still shown.

## Testing

Focused automated coverage should verify:

- Corridor-specific success: a supported market returns only enabled providers' methods.
- Unsupported market: returns `status: "unsupported"` with the appropriate reason.
- Partial provider outage: disabling one provider removes only its methods while other enabled providers remain available.
- Response payloads contain no internal provider secrets or operational details.
