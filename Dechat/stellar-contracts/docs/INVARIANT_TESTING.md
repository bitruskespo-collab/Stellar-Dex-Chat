# Invariant Testing Guide

This document describes the invariant-testing strategy used throughout the
FiatBridge Soroban contract. It is intended for contributors who are adding
new state-changing entry points, modifying accounting logic, or extending the
multisig governance flow.

---

## Why Invariants Matter

Smart contracts must hold *accounting* invariants — relationships between
on-chain storage and real token balances that, if broken, allow funds to be
drained, minted out of thin air, or double-spent. In a Soroban contract the
WASM runtime provides no implicit protection against a buggy `deposit` or
`withdraw` corrupting `total_deposited` / `total_withdrawn` bookkeeping; the
only guard is the code itself.

Invariant tests verify these relationships **after every relevant mutation**
rather than merely checking "the happy path works". They exist to catch the
kinds of regressions that unit tests miss: a reordering of arithmetic, a
missed guard, an off-by-one in a counter, or a forgetting to subtract
liabilities on a partial withdrawal.

For the security-critical guards that are easy to remove by accident — admin
authentication, signature/nonce validation, cancellation state transitions, and
uniqueness checks — see the complementary
[Mutation Testing Guide](MUTATION_TESTING.md). Where invariant tests assert that
state stays coherent, the mutation suite proves that a focused test actually
fails when one of those guards is disabled.

---

## Core Accounting Invariants

The contract enforces three fundamental invariants in
`FiatBridge::check_invariants` (see `src/lib.rs`), called at the end of every
state-changing entry point that touches token accounting:

| # | Invariant | Enforced Where | Error |
|---|-----------|----------------|-------|
| 1 | `total_deposited >= total_withdrawn` | `check_invariants` | `Error::InternalError` |
| 2 | `net_deposited = total_deposited - total_withdrawn` must be `>= total_liabilities` | `check_invariants` | `Error::InternalError` |
| 3 | on-chain token balance `>= net_deposited` | `check_invariants` | `Error::InsufficientFunds` |

`get_token_escrow_accounting(token)` adds a per-token audit decomposition:
`token_balance = user_assets + fee_liability + unassigned_dust`. The pending
withdrawal amount is a subset of user assets. Fee rounding is tracked
separately as a per-token numerator over 10,000; it is a fractional smallest
unit, not an extra token unit in the balance equation. The view returns an
error instead of a negative dust value when the tracked obligations are
underfunded.

### 1. `total_deposited >= total_withdrawn`

The contract can never withdraw more than has been deposited across its whole
lifetime. A violation here means either a corrupt counter or an exploit that
lets funds leave without a matching deposit record.

### 2. `net_deposited >= total_liabilities`

`total_liabilities` tracks funds that users have *requested* to withdraw but
not yet received (the pending withdrawal queue). The aggregate outstanding
liability can never exceed the net amount actually held by the contract. A
violation here means the contract could theoretically pay out more than it
holds.

### 3. `balance >= net_deposited`

The real on-chain token balance must always be at least the net amount the
contract owes to depositors. A violation here — balance *less than*
`net_deposited` — indicates the contract's own tokens were spent on something
other than a tracked deposit/withdrawal (e.g. an untracked fee transfer or a
bug in `withdraw_fees`).

> **Note:** `check_invariants` calls `token_client.balance()` and compares
> against the `TokenConfig` stored in persistent storage. Because the
> comparison is `>=` (not `==`), untracked "extra" balance (e.g. accrued fees
> that have not yet been withdrawn) is explicitly allowed.

---

## Differential and Adversarial Property Coverage (Issue #526)

Beyond single-entry-point invariant tests, FiatBridge maintains a
**differential / model-based property layer** that drives the contract through
long, adversarial multi-operation sequences and compares every observable
outcome against an independent reference model. This layer is designed to
search the state space for invariant violations that isolated unit tests miss.

### State model

The reference model (`FiatBridgeModel`) mirrors the contract's externally
observable state and is updated by each generated operation:

| Model field | Mirrors |
|-------------|---------|
| `deposits: Map<Address, i128>` | per-user deposited principal |
| `receipts: Map<u64, Receipt>` | issued deposit receipts and their status |
| `withdrawals: Map<u64, WithdrawalRequest>` | queued withdrawal requests and lifecycle state |
| `queue: Vec<u64>` | FIFO / risk-tier withdrawal ordering |
| `fees_accrued: i128` | fee liability tracked per token |
| `admins: Set<Address>` | admin roster and privilege changes |
| `oracle_price: Option<Price>` | last accepted oracle price and timestamp |
| `caps: Caps` | deposit / withdrawal / per-token caps |
| `paused: bool` | circuit-breaker and pause state |
| `timelock: TimelockState` | pending upgrade / admin timelock transitions |

Each generated operation is applied to **both** the model and the contract.
The model predicts either `Ok(expected_state)` or `Err(expected_error)`; the
contract outcome must match exactly. Any divergence is a counterexample.

### Operation generators

Generated sequences draw from the following operation families, covering both
success and expected-error outcomes:

- **Deposits** — valid amounts, zero, negative, and `i128::MAX` overflow
  boundaries; disallowed tokens; paused contract.
- **Receipts** — issuance, lookup, and consumption of deposit receipts.
- **Withdrawals** — request, execute, cancel, and reclaim-expired, including
  duplicate and out-of-order execution attempts.
- **Queue operations** — enqueue/dequeue ordering, priority-tier promotion,
  and cancellation of queued entries.
- **Fees** — fee accrual, rounding boundaries, and `withdraw_fees` by the fee
  recipient.
- **Admin actions** — add/remove admin, set operator, denylist updates, and
  privilege changes attempted by non-admins (expected `Unauthorized`).
- **Oracle / cap updates** — price updates, stale-oracle rejection, and cap
  tightening/loosening.
- **Timelock transitions** — propose/execute upgrade before, at, and after the
  timelock boundary.

### Shrinking and reproducible regressions

When a sequence violates an invariant, the runner **shrinks** it to a minimal
failing prefix by repeatedly dropping operations while the failure persists.
The minimized sequence is serialized (operation list + seed) and stored as a
regression fixture so it replays deterministically. A failing invariant emits
reproduction instructions containing the seed, the minimized operation list,
the expected vs. actual outcome, and the invariant identifier from the catalog
below.

### Invariant catalog

Each invariant is mapped to the tests that enforce it. On-chain invariants are
enforced by contract code and asserted by tests; operational invariants are
enforced by the test harness / CI process.

| ID | Invariant | Enforcement | Tests |
|----|-----------|-------------|-------|
| `INV-A1` | `total_deposited >= total_withdrawn` | on-chain (`check_invariants`) | `test_deposit_invariants`, differential model |
| `INV-A2` | `net_deposited >= total_liabilities` | on-chain (`check_invariants`) | `test_request_withdrawal_invariants`, differential model |
| `INV-A3` | `token_balance >= net_deposited` | on-chain (`check_invariants`) | `test_execute_withdrawal_invariants`, differential model |
| `INV-Q1` | queue order respects priority tier then FIFO | on-chain (scheduler) | `test_get_next_priority_withdrawal_invariants`, differential model |
| `INV-Q2` | cancelled/executed requests leave the queue exactly once | on-chain | `test_cancel_withdrawal_invariants`, differential model |
| `INV-Z1` | paused contract rejects state-changing entry points | on-chain | `test_pause_invariants`, differential model |
| `INV-P1` | only admins may mutate admin/operator/cap state | on-chain | `test_set_operator_invariants`, mutation suite |
| `INV-C1` | stale oracle data is rejected | on-chain | differential model (stale-oracle generator) |
| `INV-C2` | cap updates bound subsequent deposits/withdrawals | on-chain | differential model (cap generator) |
| `INV-E1` | overflow boundaries return typed errors, never panic | on-chain | differential model (overflow generator) |
| `INV-T1` | timelock transitions are inert before the boundary | on-chain | `test_execute_upgrade_timelock_invariants`, differential model |
| `INV-O1` | CI runs are deterministic and make no ledger-timing assumptions | operational | CI fuzz profile |

### CI fuzz / property profile

A bounded CI profile runs the differential property suite with a fixed seed
and a documented execution budget (operation count and case count) so runs
are reproducible and time-bounded. The profile never asserts on absolute
ledger timestamps; it advances ledger time explicitly through the test
environment, so results do not depend on wall-clock or ledger timing.

---

## Test Organisation

Invariant test modules live in `src/` alongside the contract code. A file in
`src/` is compiled only if `lib.rs` declares it with a `mod` line. An
undeclared file is never compiled, whatever attributes it carries, so its
tests never run.

### Formal specification

[`docs/FIATBRIDGE_INVARIANT_SPEC.md`](FIATBRIDGE_INVARIANT_SPEC.md) is the
**canonical executable specification** for FiatBridge's accounting,
authorization, queue-ordering, and pause invariants. It numbers each invariant
(`INV-A1–A3`, `INV-Q1–Q4`, `INV-Z1–Z3`, `INV-P1–P3`, `INV-C1–C2`, `INV-E1`),
documents the token-behavior and ledger-time assumptions they depend on, and
contains a coverage matrix mapping every test module to the invariants it
asserts. Update that document whenever a new invariant or test module is added.

### Registered invariant modules

Each of these is declared in `lib.rs` behind `#[cfg(test)]`:

| Module | Scope |
|--------|-------|
| `test_approve_multisig_action_invariants` | multisig approval list |
| `test_revoke_multisig_approval_invariants` | multisig approval revocation |
| `test_propose_multisig_action_invariants` | multisig proposal creation |
| `test_get_multisig_proposal_invariants` | read-only proposal accessor |
| `test_propose_upgrade_invariants` | governed upgrade proposal state |
| `test_execute_upgrade_invariants` | `execute_upgrade` rejection codes |
| `test_execute_upgrade_timelock_invariants` | upgrade timelock boundary and inertness |
| `test_request_withdrawal_invariants` | withdrawal-queue entry accounting |
| `test_execute_withdrawal_invariants` | withdrawal execution accounting |
| `test_cancel_withdrawal_invariants` | withdrawal cancellation and liability release |
| `test_reclaim_expired_withdrawal_invariants` | reclaiming expired withdrawal requests |
| `test_set_withdrawal_expiry_invariants` | withdrawal expiry configuration |
| `test_get_withdrawal_request_invariants` | read-only withdrawal request accessor |
| `test_get_next_priority_withdrawal_invariants` | read-only risk-tier scheduler |
| `test_set_operator_invariants` | operator roster, cap and nonces |
| `test_is_denied_invariants` | read-only denylist lookup |
| `test_denylist_invariants` | `deny_address` / `remove_denied_address` and denylist enumeration |
| `test_token_allowlist_invariants` | per-token allowlist setters, deposit gate and enumeration |
| `test_set_fee_recipient_invariants` | fee recipient configuration |
| `test_reset_circuit_breaker_invariants` | manual circuit breaker reset |
| `test_set_circuit_breaker_threshold_invariants` | circuit breaker threshold configuration |
| `test_set_circuit_breaker_reset_window_invariants` | circuit breaker auto-reset window |
| `test_migrate_escrow_invariants` | escrow storage migration |
| `test_get_deploy_config_hash_invariants` | read-only deployment config hash |
| `test_withdrawal_lifecycle_model` | stateful model-based withdrawal lifecycle (Issue #173) |

`lib.rs` also registers other test modules that are not invariant suites,
such as `test`, `test_init_validation`, `test_heartbeat_batch` and
`test_withdraw_circuit_breaker`. Treat the `mod` lines at the end of
`lib.rs` as the source of truth.

### Unregistered files

Some `test_*.rs` files in `src/` are not declared in `lib.rs` and are
therefore not compiled. Among them are `test_deposit_invariants.rs`,
`test_pause_invariants.rs`, `test_withdraw_fees_invariants.rs`,
`test_execute_multisig_action_invariants.rs` and
`test_get_multisig_signers_invariants.rs`. The inner `#![cfg(test)]` some of
them carry does not change this: without a `mod` line the compiler never
reads the file. Registering them is tracked in issue #1380. Until that lands,
the suites described below for these files do not run in CI.

### Adding a new test module

1. Create `src/test_<entry_point>_invariants.rs`. Start it with a `//!` doc
   comment describing the invariants it asserts.
2. Declare it at the end of `lib.rs`:

   ```rust
   #[cfg(test)]
   mod test_<entry_point>_invariants;
   ```

   Without this line the file is silently ignored.
3. Leave out an inner `#![cfg(test)]`. The `#[cfg(test)]` on the `mod` line
   already gates the fi