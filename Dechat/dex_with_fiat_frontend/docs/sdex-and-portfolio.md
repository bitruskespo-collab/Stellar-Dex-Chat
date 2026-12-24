# SDEX offers and portfolio

The connected wallet can create and cancel SDEX offers and review its open
offers and account balances from the **Offers** and **Portfolio** screens.
Offer review uses the seven-decimal precision defined by Stellar and only
allows assets present in the connected account's native balance or trustlines.
Offers remain on the SDEX until cancelled; Stellar offers do not have a
native automatic expiration time.

The account tools query Horizon on the wallet's selected supported network.
Open-offer and balance requests are scoped to the connected account. A Horizon
failure is shown as unavailable data, separately from a successful empty
result. Portfolio prices are indicative, denominated in USD, timestamped, and
shown only when a supported live price is available; a failed price request
never changes or hides the raw balance. Native XLM is currently the only asset
with a trusted price mapping; trustline symbols alone are not sufficient to
establish an issuer's identity or valuation.

## Portfolio asset pins

The Portfolio screen supports a browser-local list of up to 100 pinned assets.
Pins are independent of account balances and are stored in a versioned
`localStorage` record scoped to the user's local browser profile; switching
wallet accounts or networks does not change the pinned list. Users can pin XLM
or an issued asset by code and Stellar issuer, reorder or unpin entries, and
pin assets that are not currently held. In the balances table, pinned assets
appear before unpinned balances and retain the saved pin order. Invalid or
corrupted records are safely reduced to valid entries (or an empty list), and
older unversioned/version-zero records are migrated to the current schema.
These pins are for display and organization only; they do not add a trustline,
change a balance, or enable unsupported trading.

Creating an offer requires a separate review step before the wallet is asked
to sign. Cancelling an offer shows its identifier and asset pair, then refreshes
the offer on Horizon and verifies the connected wallet again before requesting
the signature. Only the seller account can cancel that offer; a changed offer
must be refreshed and confirmed again, and a successful submission immediately
removes the offer from the local open-offer list.

## Provider bank-directory normalization

Provider bank catalogs are normalized into one stable schema before they are
shown to users or used to build payout destinations. Each normalized entry
contains:

- `code` — the canonical bank code used for corridor routing.
- `name` — the display name shown in the bank picker.
- `market` — the destination-market identifier (for example, the corridor's
  destination country/currency market) preserved from the provider result.
- `freshness` — the source timestamp/age of the provider catalog entry so the
  UI can indicate how current the directory data is.

Normalization is deterministic: duplicate entries for the same canonical code
and market are collapsed to a single result (preferring the freshest source),
and malformed entries (missing code, name, or market) are dropped rather than
surfacing partial records. Destination-market identifiers from the provider
response are preserved unchanged so corridor-specific routing continues to
work.

Operators configure the provider bank-directory source per corridor; the
normalized output is what the beneficiary bank picker consumes, and users see
the canonical display name plus a freshness indicator for the directory data.
