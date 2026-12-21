# DEX with Fiat Frontend

## Settlement-window estimates

Before a payout is confirmed, the frontend displays a corridor-aware settlement
estimate derived from the supported provider's calendar data.

### User-visible behavior

- The estimate is shown on the payout confirmation step, before the user
  confirms the payout.
- The estimate always identifies the applicable time zone (for example,
  `UTC` or the provider's corridor time zone) so the window is unambiguous.
- The displayed window is explicitly labeled as an **estimate**, not a
  guarantee.
- When calendar data for the corridor is unavailable, the UI shows an
  "unavailable" / "unknown" state instead of a fabricated or promised window.
  No false settlement promise is shown.
- Weekend and non-business-day corridors are reflected using the provider
  calendar data rather than assuming next-business-day settlement.

### Operator configuration

- Settlement estimates rely on the supported provider's calendar data. Ensure
  the provider calendar source is configured and reachable for the corridors
  you support.
- If the calendar source is not configured or fails to respond, the frontend
  degrades to the unavailable state described above; no configuration is
  required to enable that fallback.
- Time zone shown in the estimate comes from the provider calendar data for the
  corridor. Keep provider calendar data current so the displayed time zone and
  windows remain accurate.

### Tests

Focused automated coverage verifies:

- Corridor-specific success cases, including weekend handling.
- Calendar-data failure cases, confirming the unavailable state is shown and
  no false promise is rendered.

## Payout fee breakdown

Wherever the underlying quote provides fee components, the payout confirmation
step presents each fee source separately instead of collapsing them into a
single opaque number.

### User-visible behavior

- Platform, FX, provider, and network fees are each shown as their own line
  item when the quote supplies that component.
- The displayed total reconciles exactly to the quote total; the breakdown is
  derived from the quote values (including rounding) rather than recomputed
  independently.
- When a fee component is not provided by the quote, it is labeled as
  unavailable (for example, "Not provided") rather than being assumed to be
  zero.
- The breakdown is only shown for quotes that carry per-source fee data; quotes
  without it continue to display the total as before.

### Operator configuration

- No additional configuration is required. Fee components are read from the
  quote returned by the supported provider; ensure the provider quote response
  includes the per-source fee fields for the corridors you support.
- If a provider omits a fee component, the UI surfaces it as unavailable rather
  than inferring a value.

### Tests

Focused automated coverage verifies:

- Rounding behavior so the displayed breakdown total reconciles exactly to the
  quote total.
- Missing fee components are labeled as unavailable rather than treated as
  zero.

## Payout-method selector

The payout step lets the user choose among the payout methods that are actually
enabled for the selected destination corridor.

### User-visible behavior

- Only payout methods enabled for the selected destination corridor are offered
  in the selector; methods unsupported for that corridor are not shown.
- Changing the payout method invalidates dependent beneficiary fields (for
  example, account number, IBAN, or wallet address) and clears any existing
  quote state, so stale data from the previous method is never reused.
- Submission is blocked when the selected payout method is not supported for the
  corridor, with a clear validation message instead of sending an unsupported
  request.
- If the payout method changes while a quote request is in flight, the in-flight
  response is discarded and the quote is re-requested for the newly selected
  method.

### Operator configuration

- Payout-method availability is driven by the supported provider's corridor
  configuration. Ensure the provider exposes the enabled payout methods per
  destination corridor for the corridors you support.
- No additional frontend configuration is required; the selector reflects the
  provider's enabled methods for the selected corridor.

### Tests

Focused automated coverage verifies:

- Corridor-specific success cases, where only the enabled payout methods are
  offered.
- Corridor-specific failure cases, where an unsupported method cannot be
  submitted.
- Selection changes during an in-flight quote, confirming the stale response is
  discarded and dependent beneficiary fields and quote state are invalidated.

## Beneficiary nicknames

Users can assign a private nickname to a verified beneficiary. Nicknames are
user-managed labels only and never change the provider-held identity data.

### User-visible behavior

- A nickname is clearly distinguished from provider-verified fields (for
  example, beneficiary name, account number, IBAN, or wallet address). It is
  presented as a user-managed label, not as verified identity data.
- Nicknames are bounded in length; input beyond the maximum length is rejected
  with a clear validation message.
- Nicknames can be edited and deleted by the user at any time.
- Nicknames are scoped to the wallet/account that created them. Changing the
  active wallet or account does not expose nicknames from another scope, and
  nicknames are not shared across scopes.
- Nicknames are stored with the existing privacy controls applied to
  user-managed beneficiary data; they are never sent to the provider as
  identity data.

### Operator configuration

- No additional configuration is required. Nicknames are stored using the
  existing privacy controls for user-managed beneficiary data.
- Provider-held beneficiary identity fields remain the source of truth for
  verification and payout; nicknames are display-only labels.

### Tests

Focused automated coverage verifies:

- Corridor-specific success and failure cases for assigning a nickname.
- Editing and deleting a nickname.
- Wallet/account scope changes, confirming nicknames are isolated per scope
  and do not leak across scopes.

## Issuer metadata refresh and cache invalidation

Asset metadata (issuer name, trust labels, and related issuer details) is
cached with a bounded lifetime so issuer changes do not leave indefinitely
stale trust labels.

### Developer behavior

- Every cache entry records its **source** (the origin the value was fetched
  from) and its **expiry** timestamp, so the age and provenance of a label are
  always known.
- Entries are refreshed once their expiry passes. Refresh is bounded: only one
  refresh per entry is in flight at a time, and concurrent callers share the
  result of that refresh instead of issuing duplicate requests.
- If a refresh fails, the last-known value is preserved and marked as
  **stale** rather than being dropped or replaced with an empty value. Stale
  entries are retried on the next refresh opportunity.
- Invalidation is deterministic: invalidating an entry (or a whole source)
  removes it immediately and any in-flight refresh that started before the
  invalidation is discarded, so a late response can never repopulate an
  invalidated entry.

### Operator configuration

- The refresh policy is configured through the metadata cache settings:
  - `metadataCacheTtlMs` — maximum age of a cached entry before it is
    considered expired and eligible for refresh.
  - `metadataRefreshTimeoutMs` — upper bound on a single refresh attempt.
  - `metadataStaleGraceMs` — how long a stale last-known value may continue to
    be served (with a stale marker) while refreshes fail.
- No additional configuration is required to enable the stale fallback; it is
  always applied when a refresh fails.

### Tests

Focused automated coverage verifies:

- Expiry: entries past their TTL are refreshed and updated.
- Failure: a failed refresh preserves the last-known value with a stale marker.
- Concurrent refresh: simultaneous callers trigger a single refresh and share
  its result, and a response arriving after invalidation is discarded.

## Network-aware asset compatibility

Asset selection is validated against a network-specific manifest so users
cannot select assets that are not available on the currently connected Stellar
network.

### Developer behavior

- Each supported network (for example, mainnet and testnet) has its own asset
  manifest listing the assets that are available on that network.
- Every asset selection is validated against the manifest for the currently
  connected network **before** a quote or transaction is created. An asset that
  is not in the manifest for the active network cannot be selected or used to
  build a quote or transaction.
- When the connected account or network changes, any selection that is
  incompatible with the new network is invalidated, and the UI displays a
  recovery action (for example, re-selecting a compatible asset or switching
  back to the network where the asset is available).

### Operator configuration

- Asset availability is driven by the network-specific manifest. Keep the
  manifest for each supported network current so the compatibility checks
  reflect the assets you actually support.
- No additional frontend configuration is required; the manifest for the
  active network is selected automatically from the connected network.

### Tests

Focused automated coverage verifies:

- Success: assets present in the active network's manifest can be selected and
  used for quotes and transactions.
- Failure: assets absent from the active network's manifest are rejected before
  quote or transaction creation.
- Account/network changes invalidate incompatible selections and surface the
  recovery action.

## Market-data freshness

Price and order-book views expose the timestamp and freshness state of the
market values used in trading decisions.

### User-visible behavior

- Each market value is labeled with one of three distinguishable states:
  **fresh**, **stale**, or **unavailable**, together with the timestamp of the
  value it was derived from.
- Stale values are never silently reused for a new quote. When a quote is
  requested and the underlying market data is stale, the UI surfaces the stale
  state instead of presenting the old value as current.
- When no usable value exists, the **unavailable** state is shown rather than a
  fabricated or zero value.
- Out-of-order responses are handled: a delayed response that arrives after a
  newer response is discarded and does not overwrite the fresher value.

### Operator configuration

- Freshness thresholds are configured through the market-data settings:
  - `marketDataFreshnessMs` — age below which a value is considered fresh.
  - `marketDataStaleMs` — age above which a value is considered unavailable
    for new quotes.
- No additional configuration is required to enable the unavailable state; it
  is shown whenever no usable value is available.

### Tests

Focused automated coverage verifies:

- Fresh, stale, and unavailable states are distinguishable using controlled
  clocks.
- Stale values are not reused for a new quote.
- A delayed response arriving after a newer response is discarded.

## Liquidity-aware swap warnings

The swap review step warns when a route's quoted size is large relative to
available liquidity or produces a material price impact.

### User-visible behavior

- Warnings are shown on the swap review step when the quoted size exceeds the
  configured share of available liquidity or when the measured price impact
  exceeds the configured threshold.
- Each warning displays the measured impact and the timestamp of the quote it
  was computed from.
- Warnings are advisory only: they never replace or relax the exact
  minimum-received protection shown on the review step.

### Operator configuration

- Warning thresholds are explicit configuration:
  - `swapLiquidityWarningRatio` — maximum fraction of available liquidity a
    quoted size may represent before a warning is shown.
  - `swapPriceImpactWarningBps` — maximum price impact (in basis points)
    before a warning is shown.
- Thresholds are inclusive boundaries: a value exactly at the threshold does
  not trigger a warning; a value above it does.

### Tests

Focused automated coverage verifies:

- Threshold boundaries: values at and just above each configured threshold.
- Warnings display the measured impact and quote timestamp.
- The exact minimum-received protection is unchanged when a warning is shown.
