# @stellar-dex-chat/payout-api-consumer

Versioned consumer package for the FiatBridge Payout API. Package version
tracks the published contract (`docs/api/payout-openapi.yaml`, currently
**1.1.0**, schema **v1**).

## Compatibility and support policy (#464)

- **Runtimes:** Node.js >= 20 (declared in `engines`). No runtime dependencies.
- **Consumption:** import only the package entry point; it never imports
  application internals, so it can be used from any integrator codebase.
- **Versioning:** semantic versioning aligned to the contract. Additive
  fields are minor releases and are tolerated by the runtime validators
  (reported as `unknownFields`); breaking schema changes require a new
  major schema version (`v2`) and a new package major.
- **Support window:** a schema version stays supported for at least
  **6 months after formal deprecation notice** (see below).
- **Smoke test:** `npm run smoke` exercises a clean import and the public
  surface with synthetic fixtures only.

## Runtime schema validation (#465)

`validateInitiatePayoutRequest`, `validatePayoutResponse`, and
`validateErrorResponse` check payloads against the same required fields and
enums as the OpenAPI contract. `npm run check:drift` (also in CI) fails when
the package models drift from the published contract. Contract fixtures in
`fixtures/contract-fixtures.json` are synthetic and need no credentials.

## Correlation IDs (#467)

Every response carries `X-Correlation-Id`. Send your own well-formed ID
(8-128 chars, `[A-Za-z0-9._-]`) to join your logs to ours; malformed values
are replaced with a generated `req_<uuid>`. IDs are non-secret and safe for
support tickets, and are **never accepted as authorization**.

## Deprecation and sunset (#466)

Deprecated versions/fields are announced with RFC 9745 `Deprecation` and
RFC 8594 `Sunset` response headers plus a `Link: rel="deprecation"` to the
migration notice, at least 6 months before retirement. Active v1 routes
currently carry no deprecation notices.
