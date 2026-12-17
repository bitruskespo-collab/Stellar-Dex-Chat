// @stellar-dex-chat/payout-api-consumer
// Standalone consumer package for the FiatBridge Payout API (contract 1.1.0,
// schema v1). No imports from application internals; no runtime dependencies.

export const CONTRACT_VERSION = "1.1.0";
export const SCHEMA_VERSION = "v1";
export const CORRELATION_HEADER = "X-Correlation-Id";

/* ------------------------------------------------------------------ */
/* #465 Runtime schema descriptors mirroring docs/api/payout-openapi.yaml.
   scripts/check-contract-drift.mjs fails CI when these drift from the
   published contract.                                                  */
/* ------------------------------------------------------------------ */
export const PAYOUT_SCHEMAS = Object.freeze({
  InitiatePayoutRequest: {
    required: ["txHash", "contractId", "amount", "currency", "recipientAccount", "bankCode"],
    enums: { currency: ["NGN", "USD", "EUR"], schemaVersion: ["v1"], apiVersion: ["v1"] },
  },
  PayoutResponse: {
    required: ["reference", "status", "amount", "currency", "updatedAt"],
    enums: { status: ["PENDING", "PROCESSING", "SUCCESS", "FAILED", "DISPUTED"] },
  },
  ErrorResponse: {
    required: ["error", "message"],
    enums: {},
  },
});

const DECIMAL = /^(0|[1-9]\d*)(\.\d+)?$/;
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

function validateAgainst(schemaName, value, checks = {}) {
  const schema = PAYOUT_SCHEMAS[schemaName];
  const errors = [];
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, errors: [`${schemaName} must be an object`] };
  }
  for (const field of schema.required) {
    if (value[field] === undefined || value[field] === null || value[field] === "") {
      errors.push(`${field} is required`);
    }
  }
  for (const [field, allowed] of Object.entries(schema.enums)) {
    if (value[field] !== undefined && !allowed.includes(value[field])) {
      errors.push(`${field} must be one of ${allowed.join(", ")}`);
    }
  }
  for (const [field, check] of Object.entries(checks)) {
    if (value[field] !== undefined && value[field] !== null && !check(value[field])) {
      errors.push(`${field} is malformed`);
    }
  }
  // Unknown fields are tolerated for forward compatibility within a major
  // schema version; they are reported so drift is visible, not silent.
  const known = new Set([...schema.required, ...Object.keys(schema.enums),
    "schemaVersion", "apiVersion", "providerReference", "correlationId", "code"]);
  const unknownFields = Object.keys(value).filter((k) => !known.has(k));
  return { ok: errors.length === 0, errors, unknownFields };
}

export function validateInitiatePayoutRequest(value) {
  return validateAgainst("InitiatePayoutRequest", value, {
    amount: (v) => typeof v === "string" && DECIMAL.test(v) && Number(v) > 0,
    txHash: (v) => typeof v === "string" && v.length >= 8,
    recipientAccount: (v) => typeof v === "string" && /^\d{6,20}$/.test(v),
    bankCode: (v) => typeof v === "string" && v.length >= 2,
  });
}

export function validatePayoutResponse(value) {
  return validateAgainst("PayoutResponse", value, {
    amount: (v) => typeof v === "string" && DECIMAL.test(v),
    updatedAt: (v) => typeof v === "string" && ISO_DATE_TIME.test(v) && !Number.isNaN(Date.parse(v)),
    reference: (v) => typeof v === "string" && v.length > 0,
  });
}

export function validateErrorResponse(value) {
  return validateAgainst("ErrorResponse", value, {
    error: (v) => typeof v === "string" && /^[a-z0-9_]+$/.test(v),
    message: (v) => typeof v === "string" && v.length > 0,
    correlationId: (v) => isValidCorrelationId(v),
  });
}

/* ------------------------------------------------------------------ */
/* #467 Stable request correlation IDs.
   Non-secret, unique per request, safe to share in support tickets.
   A correlation ID is NEVER a credential and must never be accepted
   as authorization; resolveCorrelationId says so explicitly.        */
/* ------------------------------------------------------------------ */
const CORRELATION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$/;

export function isValidCorrelationId(value) {
  return typeof value === "string" && CORRELATION_ID_PATTERN.test(value)
    && !/^(bearer|basic)\s/i.test(value);
}

export function createCorrelationId() {
  return `req_${globalThis.crypto.randomUUID()}`;
}

/**
 * Accept a well-formed client-supplied ID (so integrators can join their
 * logs to ours); replace malformed/absent values with a fresh unique ID.
 */
export function resolveCorrelationId(clientSupplied) {
  if (isValidCorrelationId(clientSupplied)) {
    return { correlationId: clientSupplied, source: "client", trustedForAuthorization: false };
  }
  return {
    correlationId: createCorrelationId(),
    source: clientSupplied === undefined ? "generated" : "replaced-malformed",
    trustedForAuthorization: false,
  };
}

/** Fields to merge into every structured log line for the request. */
export function correlationLogFields(correlationId) {
  return { correlationId: isValidCorrelationId(correlationId) ? correlationId : createCorrelationId() };
}

export function correlationResponseHeaders(correlationId) {
  return { [CORRELATION_HEADER]: correlationLogFields(correlationId).correlationId };
}

/* ------------------------------------------------------------------ */
/* #466 Deprecation and sunset metadata (RFC 9745 / RFC 8594).
   One consistent signal in responses and docs: `Deprecation` carries
   the deprecation instant, `Sunset` the retirement instant (HTTP-date),
   and `Link` points at the migration notice. Active v1 routes have no
   notices; assertNoStaleNotices fails if a notice outlives its sunset
   on a route that is still advertised as active.                     */
/* ------------------------------------------------------------------ */
export const DEPRECATION_NOTICES = Object.freeze([
  // No active deprecations for schema v1. Example shape:
  // { route: "POST /payouts/initiate", field: "apiVersion",
  //   deprecatedAt: "2027-01-01T00:00:00Z", sunsetAt: "2027-07-01T00:00:00Z",
  //   link: "https://example.invalid/migrations/v2" }
]);

function httpDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) throw new Error(`invalid date: ${iso}`);
  return d.toUTCString();
}

export function buildDeprecationHeaders(notice) {
  if (!notice) return {};
  const deprecated = Date.parse(notice.deprecatedAt);
  const sunset = Date.parse(notice.sunsetAt);
  if (Number.isNaN(deprecated) || Number.isNaN(sunset) || sunset <= deprecated) {
    throw new Error("sunsetAt must be after deprecatedAt");
  }
  // Policy: minimum 6 months between deprecation notice and sunset.
  if (sunset - deprecated < 180 * 24 * 60 * 60 * 1000) {
    throw new Error("sunset must be at least 6 months after deprecation");
  }
  const headers = {
    Deprecation: `@${Math.floor(deprecated / 1000)}`,
    Sunset: httpDate(notice.sunsetAt),
  };
  if (notice.link) headers.Link = `<${notice.link}>; rel="deprecation"; type="text/html"`;
  return headers;
}

export function noticesForRoute(route, notices = DEPRECATION_NOTICES) {
  return notices.filter((n) => n.route === route);
}

/** Active routes must not advertise notices whose sunset has passed. */
export function assertNoStaleNotices(activeRoutes, notices = DEPRECATION_NOTICES, now = new Date()) {
  const stale = notices.filter(
    (n) => activeRoutes.includes(n.route) && Date.parse(n.sunsetAt) <= now.getTime(),
  );
  if (stale.length > 0) {
    throw new Error(`stale deprecation notices on active routes: ${stale.map((n) => n.route).join(", ")}`);
  }
  return true;
}
