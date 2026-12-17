import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertNoStaleNotices, buildDeprecationHeaders, correlationLogFields,
  createCorrelationId, isValidCorrelationId, resolveCorrelationId,
  validateErrorResponse, validateInitiatePayoutRequest, validatePayoutResponse,
} from "../src/index.js";
import fixtures from "../fixtures/contract-fixtures.json" with { type: "json" };

test("#465 fixtures validate; drifted payloads fail", () => {
  assert.equal(validateInitiatePayoutRequest(fixtures.success.initiatePayoutRequest).ok, true);
  assert.equal(validatePayoutResponse(fixtures.success.payoutResponse).ok, true);
  assert.equal(validateErrorResponse(fixtures.errors.unsupportedVersion).ok, true);
  assert.equal(validatePayoutResponse({ ...fixtures.success.payoutResponse, status: "DONE" }).ok, false);
  assert.equal(validateInitiatePayoutRequest({ ...fixtures.success.initiatePayoutRequest, amount: "-5" }).ok, false);
  const missing = { ...fixtures.success.payoutResponse }; delete missing.reference;
  assert.match(validatePayoutResponse(missing).errors.join(), /reference is required/);
  // Forward compatibility: unknown fields tolerated but reported.
  const extra = validatePayoutResponse({ ...fixtures.success.payoutResponse, futureField: 1 });
  assert.equal(extra.ok, true); assert.deepEqual(extra.unknownFields, ["futureField"]);
});

test("#467 correlation IDs: unique, propagated, malformed replaced, never authorization", () => {
  assert.notEqual(createCorrelationId(), createCorrelationId());
  const client = resolveCorrelationId("integrator-req-1234");
  assert.equal(client.correlationId, "integrator-req-1234");
  assert.equal(client.source, "client");
  for (const bad of ["", "x", "has spaces in it", "Bearer abcdefghij", 42, null]) {
    const r = resolveCorrelationId(bad);
    assert.equal(r.source, "replaced-malformed");
    assert.ok(isValidCorrelationId(r.correlationId));
  }
  assert.equal(resolveCorrelationId(undefined).source, "generated");
  assert.equal(client.trustedForAuthorization, false);
  assert.deepEqual(correlationLogFields("integrator-req-1234"), { correlationId: "integrator-req-1234" });
});

test("#466 deprecation headers consistent; stale notices on active routes fail", () => {
  const headers = buildDeprecationHeaders({
    route: "POST /payouts/initiate", deprecatedAt: "2027-01-01T00:00:00Z",
    sunsetAt: "2027-07-15T00:00:00Z", link: "https://example.invalid/migrate",
  });
  assert.match(headers.Deprecation, /^@\d+$/);
  assert.match(headers.Sunset, /GMT$/);
  assert.match(headers.Link, /rel="deprecation"/);
  assert.throws(() => buildDeprecationHeaders({
    route: "x", deprecatedAt: "2027-01-01T00:00:00Z", sunsetAt: "2027-03-01T00:00:00Z",
  }), /at least 6 months/);
  assert.deepEqual(buildDeprecationHeaders(null), {});
  const stale = [{ route: "POST /payouts/initiate", deprecatedAt: "2025-01-01T00:00:00Z", sunsetAt: "2025-08-01T00:00:00Z" }];
  assert.throws(() => assertNoStaleNotices(["POST /payouts/initiate"], stale, new Date("2026-01-01T00:00:00Z")), /stale/);
  assert.equal(assertNoStaleNotices(["POST /payouts/initiate"], [], new Date()), true);
});
