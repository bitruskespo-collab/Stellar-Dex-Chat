# Payout API versioning, deprecation, and correlation IDs

Consumer package: `packages/payout-api-consumer` (version = contract version,
currently 1.1.0 / schema v1, Node >= 20, no application-internal imports).

- **Compatibility:** additive changes are minor; breaking changes ship as a
  new schema version. Runtime validators in the package mirror the OpenAPI
  required fields/enums, and CI (`payout-api-consumer.yml`) runs the drift
  check plus synthetic contract fixtures before release.
- **Deprecation/sunset:** deprecated routes or fields return
  `Deprecation: @<unix-seconds>`, `Sunset: <HTTP-date>`, and
  `Link: <notice>; rel="deprecation"`, with at least 6 months between notice
  and sunset. Active routes must not advertise notices past their sunset;
  the package test suite enforces this. No v1 deprecations are active.
- **Correlation IDs:** responses include `X-Correlation-Id` (`req_<uuid>` or
  a well-formed client-supplied value; malformed values are replaced). The ID
  appears in structured logs and error bodies and may be quoted in support or
  reconciliation requests. It is not a credential and grants no access.
