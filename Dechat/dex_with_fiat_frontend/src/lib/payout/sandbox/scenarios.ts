/**
 * @fileoverview Deterministic provider scenarios for the payout API sandbox.
 * Issue #480.
 *
 * Integrators select a scenario by name (sandbox-only, see guard.ts) and get
 * exactly the documented state sequence every time: no randomness, no wall
 * clock, no network. `timeout-ambiguity` deliberately ends in a non-terminal
 * `unknown` state so integrators must reconcile via authoritative status
 * instead of blindly retrying (which could double-pay).
 */

import { assertSandboxAllowed, type SandboxEnv } from './guard';

export type SandboxScenarioName =
  | 'success'
  | 'delayed-completion'
  | 'rejection'
  | 'timeout-ambiguity';

export type SandboxPayoutState =
  | 'PENDING'
  | 'PROCESSING'
  | 'SUCCESS'
  | 'FAILED'
  | 'UNKNOWN';

export interface ScenarioStep {
  /** Deterministic offset from intent creation, in seconds. */
  atSeconds: number;
  state: SandboxPayoutState;
  /** Machine-readable reason for FAILED / UNKNOWN steps. */
  reason?: string;
  /** True when the caller must query authoritative status before retrying. */
  requiresReconciliation?: boolean;
}

export interface SandboxScenario {
  name: SandboxScenarioName;
  description: string;
  steps: readonly ScenarioStep[];
  terminalState: SandboxPayoutState;
}

export const SANDBOX_SCENARIOS: Readonly<
  Record<SandboxScenarioName, SandboxScenario>
> = {
  success: {
    name: 'success',
    description: 'Payout is accepted and completes normally.',
    steps: [
      { atSeconds: 0, state: 'PENDING' },
      { atSeconds: 5, state: 'PROCESSING' },
      { atSeconds: 30, state: 'SUCCESS' },
    ],
    terminalState: 'SUCCESS',
  },
  'delayed-completion': {
    name: 'delayed-completion',
    description: 'Payout stays in PROCESSING for an extended period, then succeeds.',
    steps: [
      { atSeconds: 0, state: 'PENDING' },
      { atSeconds: 5, state: 'PROCESSING' },
      { atSeconds: 900, state: 'PROCESSING' },
      { atSeconds: 3600, state: 'SUCCESS' },
    ],
    terminalState: 'SUCCESS',
  },
  rejection: {
    name: 'rejection',
    description: 'Provider rejects the payout (synthetic beneficiary problem).',
    steps: [
      { atSeconds: 0, state: 'PENDING' },
      { atSeconds: 5, state: 'PROCESSING' },
      { atSeconds: 20, state: 'FAILED', reason: 'BENEFICIARY_REJECTED' },
    ],
    terminalState: 'FAILED',
  },
  'timeout-ambiguity': {
    name: 'timeout-ambiguity',
    description:
      'Provider times out after possibly accepting the payout. Outcome is ' +
      'ambiguous: reconcile via authoritative status, never blind-retry.',
    steps: [
      { atSeconds: 0, state: 'PENDING' },
      { atSeconds: 5, state: 'PROCESSING' },
      {
        atSeconds: 65,
        state: 'UNKNOWN',
        reason: 'PROVIDER_TIMEOUT',
        requiresReconciliation: true,
      },
    ],
    terminalState: 'UNKNOWN',
  },
};

export const SANDBOX_SCENARIO_NAMES = Object.keys(
  SANDBOX_SCENARIOS,
) as SandboxScenarioName[];

export function isSandboxScenarioName(
  value: unknown,
): value is SandboxScenarioName {
  return (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(SANDBOX_SCENARIOS, value)
  );
}

export interface ScenarioRun {
  scenario: SandboxScenarioName;
  reference: string;
  /** Full documented sequence, in order. */
  sequence: ScenarioStep[];
  terminalState: SandboxPayoutState;
}

/**
 * Run a scenario deterministically. The reference is derived only from the
 * caller-supplied idempotency key, so replays are identical.
 */
export function runSandboxScenario(
  name: SandboxScenarioName,
  idempotencyKey: string,
  env: SandboxEnv = process.env,
  presentedToken?: string | null,
): ScenarioRun {
  assertSandboxAllowed(env, presentedToken);
  if (!idempotencyKey.trim()) {
    throw new Error('idempotencyKey is required for sandbox scenarios.');
  }
  const scenario = SANDBOX_SCENARIOS[name];
  return {
    scenario: name,
    reference: `sandbox_${name}_${stableHash(idempotencyKey)}`,
    sequence: scenario.steps.map((s) => ({ ...s })),
    terminalState: scenario.terminalState,
  };
}

/** State at a deterministic elapsed time (for status polling examples). */
export function scenarioStateAt(
  name: SandboxScenarioName,
  elapsedSeconds: number,
): ScenarioStep {
  const steps = SANDBOX_SCENARIOS[name].steps;
  let current = steps[0];
  for (const step of steps) {
    if (elapsedSeconds >= step.atSeconds) current = step;
  }
  return { ...current };
}

function stableHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}
