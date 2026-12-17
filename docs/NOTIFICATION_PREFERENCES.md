# Notification preferences, payout digest, delivery metrics and push status

Implements issues #456, #457, #458 and #459.

## User preferences (`src/lib/notifications/preferences.ts`)

- Channels: in-app, email, push (per device).
- Payout digest frequency: off (default, opt-in), daily, weekly or monthly,
  plus an explicit unsubscribe flag that always wins.
- Quiet hours: optional local-time window; overnight windows such as
  22:00-07:00 are supported. Start and end must differ.
- The settings UI (`src/components/NotificationPreferences.tsx`, shown in
  User Settings) uses native labelled controls, `fieldset`/`legend`
  grouping, `aria-invalid`/`aria-describedby` validation announced with
  `role="alert"`, and a polite live region for changes, so it is fully
  keyboard- and screen-reader-operable.

## Payout digest (#456, `payoutDigest.ts`)

Digests are suppressed (never sent) when the user has not opted in, has
unsubscribed, is in quiet hours, has invalid preferences, or has no
activity. A ready digest counts only the requesting owner's records in a
bounded window (clamped to 1-90 days, at most 1000 records scanned) and
contains counts plus a relative, authenticated details link only - no
amounts, bank details, addresses or message bodies.

## Delivery metrics (#457, `deliveryMetrics.ts`)

Accepted, retried, failed and suppressed outcomes are recorded with
bounded enum labels only (`channel`, `outcome`, `reason`, clamped
`attempt`). Addresses, message bodies and provider credentials passed by
callers are dropped, never emitted; unknown labels collapse to
`unknown`. In-app notification telemetry likewise no longer includes the
message text or notification id.

## Push status (#459, `pushSubscription.ts`)

Per-device status is one of subscribed, unsupported, blocked,
needs-permission, needs-reauthorization or provider-error. The UI claims
push is enabled only when permission is granted, this device has a live
subscription and no provider failure was observed. Each non-enabled state
offers device-scoped recovery actions (enable/reauthorize on this device,
browser-settings guidance, re-check, or use another channel), and status
is re-probed so permission changes are reflected without a reload.
