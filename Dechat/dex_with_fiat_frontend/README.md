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

## Stellar market data and swap quotes

The typed helpers under `src/lib/stellar` provide:

- a versioned, network-scoped asset directory with deterministic fixtures;
- normalized Horizon SDEX order-book reads with pagination and staleness
  metadata; and
- timeout-aware route quote comparison backed by a runtime-validated,
  versioned swap quote schema.

Consumers should treat an order book as live only when `stale` is false and
`complete` is true. Quote consumers should validate values through
`parseSwapQuote` (or `swapQuoteSchema`) before use or serialization.
