# DEX with Fiat Frontend

## Stablecoin price-deviation notices

Supported stable assets are checked against their configured reference price before any
quote or payout surface is rendered. A contextual notice is shown only when all of the
following hold:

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
