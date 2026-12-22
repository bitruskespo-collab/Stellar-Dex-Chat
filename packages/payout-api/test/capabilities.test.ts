import { describe, expect, it } from "vitest";
import {
  getPayoutCapabilities,
  type PayoutCapabilityResponse,
} from "../src/capabilities";
import { createProviderRegistry } from "../src/registry";

describe("getPayoutCapabilities", () => {
  it("returns supported payout methods for a destination market", () => {
    const registry = createProviderRegistry([
      {
        id: "bank-transfer",
        enabled: true,
        markets: ["US", "CA"],
        methods: ["bank_transfer"],
        metadata: { displayName: "Bank transfer" },
      },
      {
        id: "card-payout",
        enabled: true,
        markets: ["US"],
        methods: ["card"],
        metadata: { displayName: "Card payout" },
      },
    ]);

    const result = getPayoutCapabilities(registry, "US");

    expect(result).toEqual<PayoutCapabilityResponse>({
      market: "US",
      supported: true,
      methods: [
        { id: "bank_transfer", displayName: "Bank transfer" },
        { id: "card", displayName: "Card payout" },
      ],
    });
  });

  it("excludes disabled providers from the capability response", () => {
    const registry = createProviderRegistry([
      {
        id: "bank-transfer",
        enabled: true,
        markets: ["US"],
        methods: ["bank_transfer"],
        metadata: { displayName: "Bank transfer" },
      },
      {
        id: "card-payout",
        enabled: false,
        markets: ["US"],
        methods: ["card"],
        metadata: { displayName: "Card payout" },
      },
    ]);

    const result = getPayoutCapabilities(registry, "US");

    expect(result.methods).toEqual([
      { id: "bank_transfer", displayName: "Bank transfer" },
    ]);
  });

  it("returns a typed unsupported response for unknown markets", () => {
    const registry = createProviderRegistry([
      {
        id: "bank-transfer",
        enabled: true,
        markets: ["US"],
        methods: ["bank_transfer"],
        metadata: { displayName: "Bank transfer" },
      },
    ]);

    const result = getPayoutCapabilities(registry, "ZZ");

    expect(result).toEqual<PayoutCapabilityResponse>({
      market: "ZZ",
      supported: false,
      methods: [],
    });
  });

  it("handles partial provider outages without exposing internal metadata", () => {
    const registry = createProviderRegistry([
      {
        id: "bank-transfer",
        enabled: true,
        markets: ["US"],
        methods: ["bank_transfer"],
        metadata: {
          displayName: "Bank transfer",
          apiKey: "secret-key",
          endpoint: "https://internal.example",
        },
      },
      {
        id: "card-payout",
        enabled: true,
        markets: ["US"],
        methods: ["card"],
        metadata: { displayName: "Card payout" },
        unavailable: true,
      },
    ]);

    const result = getPayoutCapabilities(registry, "US");

    expect(result).toEqual<PayoutCapabilityResponse>({
      market: "US",
      supported: true,
      methods: [{ id: "bank_transfer", displayName: "Bank transfer" }],
    });
    expect(JSON.stringify(result)).not.toContain("secret-key");
    expect(JSON.stringify(result)).not.toContain("internal.example");
  });
});
