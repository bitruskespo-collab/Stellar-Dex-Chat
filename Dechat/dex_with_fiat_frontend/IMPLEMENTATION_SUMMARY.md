# Implementation Summary

## #393 Normalize provider bank-directory results by corridor

### Goal
Map provider bank catalogs into one stable schema while preserving destination-market identifiers.

### Normalized schema
Each provider bank-directory entry is normalized to a single stable shape:

- `code` — canonical bank code (trimmed, uppercased, provider-specific aliases resolved)
- `displayName` — user-visible bank name (trimmed, whitespace collapsed)
- `market` — destination-market identifier preserved from the provider payload (e.g. corridor country/currency)
- `sourceFreshness` — timestamp/version metadata describing how fresh the provider catalog entry is

### Deterministic handling
- **Duplicates:** entries that resolve to the same canonical `code` within a market are deduplicated deterministically (first valid occurrence wins; later duplicates are ignored).
- **Malformed entries:** entries missing a usable code or display name, or with an invalid market, are dropped deterministically rather than failing the whole catalog.
- **Provider variants:** provider-specific field names and casing are mapped into the canonical schema so downstream consumers see one shape regardless of provider.

### Operator configuration
- Provider bank-directory sources are configured per corridor/market; the destination-market identifier from configuration is preserved on every normalized entry.
- Operators can rely on the normalized output shape when adding or swapping providers; no consumer changes are required for provider variants.

### User-visible behavior
- Bank lists shown to users are consistent across providers: canonical codes, clean display names, and the correct destination market.
- Duplicate banks no longer appear multiple times, and malformed provider rows are silently skipped instead of breaking the bank picker.

### Verification
- Focused fixture tests cover corridor-specific success and failure cases and provider variants (field-name/casing differences, duplicates, malformed rows).
