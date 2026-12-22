# Notification preferences & delivery behavior

## Quiet hours (#450)

- Quiet hours are optional and configured per user in notification preferences (`quietHours.enabled/start/end/timeZone`).
- Times are interpreted in the user's selected IANA time zone. If the time zone is missing or invalid, evaluation falls back to the device/runtime local time zone deterministically (no crash, no silent UTC assumption).
- Overnight windows are supported (e.g. `22:00`–`07:00`).
- Daylight-saving transitions are handled by evaluating local wall-clock minutes in the selected IANA zone for the evaluated instant; DST gaps/folds follow that zone's rules deterministically.
- Urgent security notices bypass quiet hours (`shouldSuppressForQuietHours(..., { urgentSecurity: true })` / payout digest `urgentSecurity` option). Non-urgent digests/notifications are suppressed during quiet hours.

## Localized notification templates (#451)

- Email/push notification payload copy is rendered with `buildNotificationPayload(...)` using the requested locale and a safe fallback (`en`) for missing/unsupported locales.
- Stable event codes (`eventCode`) are preserved as machine identifiers and are never localized.
- Dates/times and approved disclosed amounts are formatted with locale-aware `Intl` formatting; transaction/provider/bank identifiers are never localized and remain excluded unless explicitly approved by a documented privacy decision.
- Payloads remain privacy-minimized: no amount/bank/provider reference is included by default, and deep links must be relative in-app paths.

## Stablecoin price-deviation notices (#383)

- A contextual notice is surfaced when a supported stable asset deviates from its configured reference price (e.g. `1.00` for USD-pegged assets).
- The notice is only shown when the price source is **fresh** (within the configured max age) and **validated** (well-formed, positive, and from an accepted source). Stale, missing, or failed price sources suppress the notice rather than showing a misleading deviation.
- The notice includes the observed deviation (absolute and/or percentage from the reference price) and the timestamp of the price observation used.
- Clearing uses hysteresis: the notice is raised once the deviation crosses the configured trigger threshold and is only cleared after the deviation recovers below a lower recovery threshold (or returns within tolerance), preventing flapping around the boundary.
- Source failures and hysteresis transitions are covered by focused automated tests.
