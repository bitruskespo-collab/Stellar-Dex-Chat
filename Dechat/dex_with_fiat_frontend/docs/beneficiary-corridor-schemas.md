# Corridor-Specific Beneficiary Schemas

Bank beneficiary forms are rendered and validated from the selected corridor's typed field definition instead of hard-coded country branches. Each corridor schema declares, per field:

- **label** — corridor-specific field label shown to the user.
- **required** — whether the field must be provided before submission.
- **format** — validation rule applied to the entered value (e.g. account number, IBAN, routing code).
- **helpText** — corridor-specific guidance displayed alongside the field.

## User-visible behavior

- Selecting a corridor loads that corridor's schema and renders its fields with the corridor's labels, required markers, and help text.
- Input is validated against the corridor's format rules; invalid values surface a field-level error and block submission.
- Changing the corridor clears beneficiary values that are incompatible with the newly selected corridor's schema, so stale data from a previous corridor is never submitted.

## Operator configuration

Operators configure corridor schemas in the payout capability/registry configuration. Each corridor entry maps to its typed field definitions (label, required, format, helpText). Adding or updating a corridor requires only a schema entry — no country-specific form branches in the UI.

## Verification

Automated tests cover:

- Corridor-specific success cases (valid input accepted per schema).
- Corridor-specific failure cases (invalid input rejected with the expected error).
- Schema changes reflected in rendered labels, required status, and help text.
- Clearing of incompatible values when the corridor changes.
