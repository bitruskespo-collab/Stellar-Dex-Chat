# Email notifications: privacy, delivery, verification, unsubscribe

Implements #452–#455 in
`Dechat/dex_with_fiat_frontend/src/lib/notifications/email/`.

## Payload minimization (#452)

Email and push are unauthenticated channels. Payloads contain only a
generic subject, a non-sensitive status label, and a relative in-app deep
link prompting a safe return to the authenticated application. Payout
amounts, bank account identifiers, and provider references are excluded
unless a documented privacy decision (reference, approver, approved
fields) explicitly allows a specific field. `assertPayloadMinimized`
fails closed if a sensitive source value appears in a payload without
such a decision, and tests assert payload contents.

## Provider adapter (#453)

Policy code depends on the typed `EmailDeliveryProvider` interface.
Outcomes are normalized to `accepted`, `transient_failure` (retryable,
with optional `Retry-After`), and `permanent_rejection`. Credentials are
injected server-side into the adapter (`createHttpEmailProvider`) and are
never bundled, logged, or sent to the client. `FakeEmailProvider` gives
deterministic, scriptable contract tests.

## Email ownership verification (#454)

Account-specific payout notices are denied until the destination address
is verified. Verification tokens are opaque, single-use, expire after
24 hours, are stored only as SHA-256 hashes, and are scoped to the
account and normalized address. Issuing a new token or changing the
address invalidates outstanding tokens and prior verification.

## One-click unsubscribe (#455)

Optional categories carry RFC 2369 `List-Unsubscribe` and RFC 8058
`List-Unsubscribe-Post: List-Unsubscribe=One-Click` headers. Tokens are
opaque, scoped to one account and category, stored hashed, and revocable
(`revokeAll` on compromise). Applying an unsubscribe is idempotent, so
mail-client prefetch or replay is harmless; users can re-subscribe from
account settings. Mandatory security communication (`security_alert`)
can never be unsubscribed and carries no unsubscribe header.

## User preferences and operations

- Preferences are per account and per optional category; opting out of
  one category does not affect others or security alerts.
- Sends carry a caller-supplied idempotency key so provider retries
  cannot duplicate a notice.
- Transient failures may be retried with backoff honoring
  `Retry-After`; permanent rejections should surface for address hygiene
  (prompt the user to update and re-verify their address).
