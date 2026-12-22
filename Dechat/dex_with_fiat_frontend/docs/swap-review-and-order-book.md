# Stellar swap review and order book

The `/swap` page requests a strict-send path from Horizon for the selected
assets and amount. Every fresh quote displays expected output, minimum output
after slippage, the available price-impact estimate, an estimated network fee,
and the app's zero provider fee. Quote data expires after 30 seconds; changes
to the assets, amount, slippage, or connected account invalidate it. The user
must explicitly confirm the current quote before signing.

The transaction is built from that quote's source amount, destination,
minimum output, path, source account, and network passphrase. Freighter's
account and network are checked immediately before signing and again before
submission. Expired quotes and changed wallet context prevent submission.

The order book displays the first ten Horizon levels for the selected pair.
Levels are sorted by rational price, cumulative source amounts use integer
stroops, and the view distinguishes loading, unavailable, and stale data.

The quote and order book use the configured Horizon URL
(`NEXT_PUBLIC_STELLAR_HORIZON_URL`) and the deployment network passphrase.

## Stablecoin price-deviation notices

When a supported stable asset trades away from its configured reference price,
the swap review surfaces a contextual notice. The notice is only shown when
the price source is fresh and validated; a failed, stale, or unvalidated source
suppresses it rather than displaying a misleading deviation. The notice
includes the observed deviation from the reference price and the timestamp of
the price observation.

To avoid flicker around the threshold, the notice uses hysteresis: it is raised
once the deviation crosses the configured trigger threshold and is cleared
only after the deviation recovers below the configured recovery threshold.

Automated coverage exercises the success path (fresh, validated source raises
the notice with deviation and timestamp), source failure (no notice is shown),
and hysteresis behavior (the notice persists until the recovery condition is
met).
