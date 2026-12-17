// #464 clean install/usage smoke test: import the package by its public
// entry point only (no application internals) and exercise the surface.
import assert from "node:assert/strict";
import * as consumer from "../src/index.js";
import fixtures from "../fixtures/contract-fixtures.json" with { type: "json" };

assert.equal(consumer.CONTRACT_VERSION, "1.1.0");
assert.equal(consumer.validateInitiatePayoutRequest(fixtures.success.initiatePayoutRequest).ok, true);
assert.equal(consumer.validatePayoutResponse(fixtures.success.payoutResponse).ok, true);
assert.equal(consumer.validateErrorResponse(fixtures.errors.validationError).ok, true);
assert.ok(consumer.isValidCorrelationId(consumer.createCorrelationId()));
console.log("payout-api-consumer smoke ok");
