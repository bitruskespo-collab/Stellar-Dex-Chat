# DEX with Fiat Frontend

## Stablecoin price-deviation notices

## Beneficiary verification outcomes (#392)

Beneficiary verification results are rendered as one of four distinct user-visible states. Raw provider responses, provider error codes, and beneficiary account details are never shown in rendered text.

| State | User-visible meaning | Retry guidance |
| --- | --- | --- |
| Verified | The beneficiary account was verified and can receive payouts. | No retry needed. |
| Rejected | The beneficiary account could not be verified. | Review the beneficiary details and submit a new verification request. |
| Inconclusive | The provider could not determine a result. | Wait briefly and retry verification; if it persists, contact support. |
| Unavailable | Verification is temporarily unavailable. | Retry later; no beneficiary changes are required. |

### Operator configuration

- Provider verification outcomes are mapped to the four states above before rendering; unmapped or malformed provider responses fall back to `Unavailable`.
- Provider codes and account identifiers are logged only in server-side diagnostics and must not be included in user-facing messages.
- Corridor-specific success and failure cases are covered by automated tests to ensure state mapping and redaction behavior.

## Provider bank-directory normalization (#393)

Provider bank catalogs are normalized into one stable schema before being shown to users or used for payout routing. Each normalized entry contains:

| Field | Meaning |
| --- | --- |
| `code` | Canonical bank code used for routing and deduplication. |
| `displayName` | User-visible bank name. |
| `market` | Destination-market identifier preserved from the corridor/provider response. |
| `sourceFreshness` | Timestamp/age of the provider catalog the entry came from. |

### Operator configuration

- Normalization is applied per corridor; destination-market identifiers from the provider response are preserved rather than overwritten by the corridor default.
- Duplicate entries are resolved deterministically (canonical code + market, keeping the freshest source) so repeated provider responses produce stable output.
- Malformed entries (missing code, name, or market) are dropped deterministically and never surfaced to users.
- Corridor-specific success and failure cases, plus provider variants, are covered by fixture tests.

### User-visible behavior

- Users see a single consistent bank list per corridor with canonical codes and display names, regardless of which provider supplied the catalog.
- Stale or malformed provider entries are omitted rather than shown as broken options.

## Payout quote snapshot binding (#394)

Every payout quote records the destination market and payout method used to calculate it. Transfer initiation validates the submitted beneficiary against that snapshot before any payout is created.

### Operator configuration

- Quote snapshots persist `destinationMarket` and `payoutMethod` alongside the quoted amounts and fees; these fields are immutable once the quote is issued.
- Transfer initiation rejects requests where the submitted beneficiary's destination market or payout method differs from the quote snapshot, returning a validation error instead of creating a payout.
- Quote snapshots carry an expiry; transfer initiation rejects expired snapshots and requires the user to request a fresh quote.
- Corridor-specific success and failure cases, including beneficiary mutation after quote creation and expired snapshots, are covered by integration tests.

### User-visible behavior

- If the beneficiary's destination or payout method changes after a quote is created, the user is prompted to request a new quote rather than proceeding with a mismatched payout.
- Expired quotes cannot be used to initiate a transfer; the user is asked to refresh the quote.

## Cross-service load and capacity limits (#534)

- The price source is **fresh** (its observation timestamp is within the configured
  `STABLECOIN_PRICE_MAX_AGE_MS` window).
- The price source is **validated** (the feed returned a positive, finite price and the
  source passed its integrity check).
- The observed deviation `|observed - reference| / reference` exceeds the configured
  `STABLECOIN_DEVIATION_THRESHOLD` (default `0.005`, i.e. 0.5%).

The notice includes the observed deviation (in basis points) and the price source
timestamp so users can judge how current the signal is.

### Hysteresis and recovery

To avoid flicker around the threshold, notices use hysteresis: once raised, a notice is
cleared only after the deviation falls back below the configured
`STABLECOIN_DEVIATION_RECOVERY_THRESHOLD` (default `0.0025`, i.e. 0.25%) **and** a fresh,
validated price has been observed. Stale or failed price sources never raise or clear a
notice; the last known state is retained until a fresh, validated observation arrives.

### Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `STABLECOIN_PRICE_MAX_AGE_MS` | `60000` | Maximum age of a price observation to be considered fresh. |
| `STABLECOIN_DEVIATION_THRESHOLD` | `0.005` | Deviation ratio that raises a notice. |
| `STABLECOIN_DEVIATION_RECOVERY_THRESHOLD` | `0.0025` | Deviation ratio below which a raised notice clears. |

### Testing

Focused automated coverage lives alongside the notice logic and exercises:

- Raising a notice when a fresh, validated price deviates beyond the threshold.
- Suppressing the notice when the price source is stale or fails validation.
- Hysteresis: the notice persists between the recovery and deviation thresholds and
  clears only once the recovery condition is met with a fresh, validated price.
