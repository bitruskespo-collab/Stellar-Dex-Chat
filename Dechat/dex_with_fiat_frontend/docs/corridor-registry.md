# Payout corridor registry

The payout corridor registry is the versioned source of truth for supported
country, fiat currency, payout method, provider, and required beneficiary
fields. It lives at
`src/lib/payout/__fixtures__/corridorRegistry.v1.json`.

The registry is parsed with a strict Zod schema when the application starts.
Invalid or duplicate enabled combinations fail closed instead of being used by
quote or payout APIs.

## Operator configuration

Each corridor has:

- `id`: stable corridor identifier.
- `enabled`: whether the combination is available.
- `country`: ISO two-letter code, display name, and accepted aliases.
- `fiatCurrency`: ISO three-letter code and minor-unit precision.
- `payoutMethods`: supported method ids, provider, and required beneficiary
  field names.

The current registry enables Nigeria / NGN / `bank_transfer` through the
Paystack provider. A disabled corridor remains in the registry for auditability
but cannot resolve for a quote or recipient request.

## Adding a corridor

1. Add a corridor object to `corridorRegistry.v1.json`.
2. Keep `schemaVersion` at `v1` unless the schema itself is intentionally
   changed.
3. Add every accepted country alias and the exact fiat currency code.
4. Add the payout method, provider, and required beneficiary fields.
5. Keep country/currency/payout-method ids unique among enabled corridors.
6. Add focused fixture and resolver tests for success and rejection cases.

The shared quote and payout APIs resolve the exact corridor before invoking
provider logic. Adding a corridor does not require changing shared payout
control flow. Provider-specific transport or beneficiary-field behavior still
requires a provider adapter change when the new corridor uses a new provider or
field shape.

## User-visible behavior

- A valid country/currency/method combination receives the normal quote or
  recipient flow.
- An unsupported or disabled combination returns a validation error before a
  quote provider is called.
- The API reports the unsupported corridor without exposing provider secrets or
  internal configuration.
