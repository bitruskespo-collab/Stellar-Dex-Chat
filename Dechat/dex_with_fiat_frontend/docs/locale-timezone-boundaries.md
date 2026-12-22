# Locale Runtime Architecture and Release Governance

This document defines the single-sourced locale runtime contract shared by the
frontend (`Dechat/dex_with_fiat_frontend/src/locales/`) and operational
notification templates. It covers fallback, pluralization, formatting, RTL
layout, and release completeness.

## 1. Supported locale metadata (single source of truth)

Supported locales are declared once in `src/locales/index.ts` as a typed
`LocaleMetadata` record. Every consumer (UI runtime, notification templates,
CI validation) reads from this record instead of maintaining its own list.

```ts
export type LocaleDirection = 'ltr' | 'rtl';

export interface LocaleMetadata {
  /** BCP 47 identifier, e.g. 'en-US', 'ar-SA'. */
  id: string;
  /** Human-readable label for locale pickers. */
  label: string;
  /** Text direction for layout. */
  direction: LocaleDirection;
  /** Default IANA time zone for this locale. */
  timeZone: string;
  /** Default currency code (ISO 4217) for this locale. */
  currency: string;
  /** Whether this locale blocks a release if incomplete. */
  releaseBlocking: boolean;
}
```

Notification templates MUST use the same BCP 47 identifiers as the frontend.
Template locale keys are validated against this record in CI, so a template
cannot ship for a locale the frontend does not support (and vice versa).

## 2. Typed message keys

Message catalogs are typed against a canonical key union derived from the
base (`en-US`) catalog:

```ts
export type MessageKey = keyof typeof enUS;
export type MessageCatalog = Record<MessageKey, string>;
```

Adding a key to the base catalog makes it required in every release-blocking
locale at type-check time. Keys present in a non-base locale but absent from
the base catalog are treated as stale and rejected by CI.

## 3. Fallback policy

Missing keys follow a deterministic, tested fallback chain:

1. Requested locale catalog.
2. Base locale (`en-US`) catalog.
3. The key itself, rendered as a visible marker (`⟦key⟧`) so gaps are never
   silently hidden in QA.

Fallback resolution is implemented in a single `resolveMessage(locale, key)`
helper and covered by unit tests for each step of the chain. Pluralized
messages use `Intl.PluralRules` with the locale identifier; a missing plural
category falls back to `other`, then to the base locale, then to the marker.

## 4. Formatting conventions

All formatting goes through shared helpers that take the locale metadata:

- **Numbers**: `Intl.NumberFormat(locale.id)`.
- **Currency**: `Intl.NumberFormat(locale.id, { style: 'currency', currency })`
  using the locale's default currency unless a transaction specifies one.
- **Dates/times**: `Intl.DateTimeFormat(locale.id, { timeZone })` using the
  locale's default IANA time zone; transaction timestamps may override with an
  explicit zone but must never rely on the host machine's zone.
- **Relative time**: `Intl.RelativeTimeFormat(locale.id)`.

Tests assert fixed instants and amounts against expected output per locale so
formatting regressions are caught before release.

## 5. RTL and text-expansion layout checks

- `direction` from locale metadata drives `dir` on the document root; RTL
  locales (`ar-SA`, `he-IL`) must not rely on hard-coded left/right CSS.
- Playwright fixtures render critical transaction flows (swap review, payout
  beneficiary form, notification preview) in both an LTR and an RTL locale.
- Text-expansion fixtures render with pseudo-localized strings (~40% longer)
  to verify buttons, labels, and table cells do not truncate or overlap.

## 6. Release completeness and stale-key validation in CI

A CI check loads the locale metadata record and every catalog:

- Every `releaseBlocking` locale must contain every `MessageKey`.
- No catalog may contain keys absent from the base catalog (stale keys).
- Notification template locale identifiers must exist in the metadata record.
- Locale metadata must have unique `id` values and valid `direction`,
  `timeZone`, and `currency` values.

Any violation fails CI, preventing incomplete or invalid release-blocking
locales from shipping.

## 7. Web and notification locale coordination

Because both surfaces read the same metadata record and BCP 47 identifiers,
adding a locale requires a single metadata entry plus its catalogs and
notification templates. CI enforces that the two surfaces stay in sync.
