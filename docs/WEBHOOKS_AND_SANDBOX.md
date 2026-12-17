# Integration webhooks and sandbox payout API

Synthetic examples only. Covers #476–#479, building on
`docs/SANDBOX_PAYOUT_TESTING.md` (sandbox lifecycle suite) without
duplicating it.

## Webhook subscription console (#476)
`GET/POST/PATCH/DELETE /api/integrations/webhooks` plus the
`WebhookSubscriptionConsole` component. Workspace owner/admin roles are
enforced server-side; viewers/members are read-only. Endpoints must be
https, must not resolve to private/loopback hosts, and stay paused until
the integrator echoes the verification token (endpoint ownership).
Supported events: `payout.quoted|initiated|succeeded|failed|reversed`.
Payloads carry payout lifecycle metadata only — no bank details or
secrets. Delivery is at-least-once, signed, bounded retries with
backoff; deduplicate on event ID.

## Delivery history (#477)
`GET /api/integrations/webhooks/deliveries?page=&pageSize=` —
workspace-scoped, paginated (max 100/page), 90-day retention bound,
response bodies redacted by default, `pending_retry` distinguished from
`terminal_failure` (after 8 attempts).

## Safe replay (#478)
`POST /api/integrations/webhooks/deliveries` with
`{action:"replay", deliveryId, actor, reason}`. Terminal deliveries
only; event ID and payload version are preserved; actor and reason are
recorded; replay is rate-limited per workspace (10/hour). Replay only
re-enqueues delivery — it has no payout dependency, so payout side
effects cannot be repeated.

## Sandbox payout API (#479)
`POST /api/integrations/sandbox/payouts` with an `sbx_` credential in
`x-sandbox-credential` and actions `quote`, `initiate`, `callback`,
`status`, `reset`. Production credentials are refused here, and
`assertNotSandboxCredential` refuses sandbox credentials on production
paths. Records are synthetic, workspace-isolated, and resettable per
workspace with no cross-environment side effects.
