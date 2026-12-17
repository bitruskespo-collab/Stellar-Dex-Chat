# Payout notifications and typed client

Covers notification history (#460), read-state synchronization (#461), the
notification policy matrix (#462), and the generated TypeScript payout
client (#463). Examples are synthetic.

## Policy matrix

`src/lib/notifications/policy.ts` maps every normalized payout state to
channels and urgency:

| State | Terminal | Channels | Urgency | Completion notice |
| --- | --- | --- | --- | --- |
| initiated | no | in-app | low | no |
| pending | no | in-app | low | no |
| processing | no | in-app | normal | no |
| success | yes | in-app, email, push | normal | yes |
| failed | yes | in-app, email, push | high | no |
| reversed | yes | in-app, email, push | high | no |
| cancelled | yes | in-app, email | normal | no |
| disputed | no | in-app, email | high | no |
| unknown | no | in-app | low | no |

Unknown or unrecognized provider statuses normalize to `unknown`: in-app
only, low urgency, headline "Payout status unconfirmed". They never produce
a completion notice. Users may opt out of email/push via preferences;
in-app history is always kept so the record stays complete.

## History, retention, pagination

`NotificationHistoryStore` (`src/lib/notifications/history.ts`) is the
account-scoped reference implementation; a persistent adapter must preserve
its semantics:

- Deduplication by `(accountId, eventId)`; redelivery returns the existing
  record.
- Retention: 90 days and at most 200 records per account by default,
  pruned on write (oldest first).
- Newest-first cursor pagination pinned to insertion sequence, so arrivals
  during paging never duplicate or skip records.
- Records cannot be listed, marked, or deleted across accounts.

## Read-state synchronization

- Each record carries a `version`. Mark-read accepts an expected version;
  a stale version returns a conflict result instead of overwriting a
  concurrent tab/device update. Repeating mark-read is a no-op.
- Mark-all-read takes a snapshot sequence; notifications arriving after the
  snapshot remain unread.
- Read state is independent of payout status and never mutates it.

## Generated TypeScript client

`packages/payout-client` is generated from `docs/api/payout-openapi.yaml`
by a dependency-free generator. The package version maps to the contract
version (currently `1.1.0`). Regenerate after any contract change:

```bash
node packages/payout-client/scripts/generate.mjs
```

CI (`.github/workflows/payout-client.yml`) fails when generated output is
stale or the package/contract versions diverge. See the package README for
usage.
