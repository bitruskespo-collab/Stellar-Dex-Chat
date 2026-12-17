/**
 * Sandbox payout API environment (#479).
 *
 * Isolated, synthetic-only environment where integrators exercise quote,
 * initiation, callback and status flows. Sandbox credentials are prefixed
 * `sbx_` and are refused by production paths; production/live credentials
 * are refused here. Records live in a sandbox-only store keyed by
 * workspace, resettable per workspace, and never reach production
 * providers or databases (no provider/DB imports in this module).
 * Builds on the existing sandbox lifecycle suite
 * (docs/SANDBOX_PAYOUT_TESTING.md) by exposing it as an integrator API.
 */
import crypto from 'node:crypto';

export type SandboxPayoutStatus =
  | 'quoted'
  | 'initiated'
  | 'succeeded'
  | 'failed';

export interface SandboxPayout {
  id: string;
  workspaceId: string;
  environment: 'sandbox';
  status: SandboxPayoutStatus;
  amountMinor: number;
  currency: string;
  syntheticBeneficiary: string;
  quote: { rate: string; feeMinor: number; expiresAt: string };
  callbackReceivedAt: string | null;
  createdAt: string;
}

const store = new Map<string, SandboxPayout>();

export function assertSandboxCredential(credential: string | null): void {
  if (!credential || !credential.startsWith('sbx_')) {
    throw new Error(
      'Sandbox API requires an sbx_ credential; production credentials are refused',
    );
  }
}

/** Production paths call this to prove sandbox records cannot leak in. */
export function assertNotSandboxCredential(credential: string | null): void {
  if (credential?.startsWith('sbx_')) {
    throw new Error('Sandbox credentials cannot reach production');
  }
}

function assertWorkspace(workspaceId: string): void {
  if (!workspaceId?.trim()) throw new Error('workspaceId is required');
}

export function sandboxQuote(input: {
  workspaceId: string;
  credential: string | null;
  amountMinor: number;
  currency: string;
}): SandboxPayout {
  assertSandboxCredential(input.credential);
  assertWorkspace(input.workspaceId);
  if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new Error('amountMinor must be a positive integer (minor units)');
  }
  const payout: SandboxPayout = {
    id: `sbx_pay_${crypto.randomUUID()}`,
    workspaceId: input.workspaceId,
    environment: 'sandbox',
    status: 'quoted',
    amountMinor: input.amountMinor,
    currency: input.currency.toUpperCase(),
    syntheticBeneficiary: 'synthetic-beneficiary-001',
    quote: {
      rate: '1.0000',
      feeMinor: Math.ceil(input.amountMinor * 0.01),
      expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    },
    callbackReceivedAt: null,
    createdAt: new Date().toISOString(),
  };
  store.set(payout.id, payout);
  return payout;
}

function getOwned(workspaceId: string, payoutId: string): SandboxPayout {
  assertWorkspace(workspaceId);
  const payout = store.get(payoutId);
  if (!payout || payout.workspaceId !== workspaceId) {
    throw new Error('Sandbox payout not found');
  }
  return payout;
}

export function sandboxInitiate(input: {
  workspaceId: string;
  credential: string | null;
  payoutId: string;
}): SandboxPayout {
  assertSandboxCredential(input.credential);
  const payout = getOwned(input.workspaceId, input.payoutId);
  if (payout.status !== 'quoted') {
    throw new Error(`Cannot initiate payout in status ${payout.status}`);
  }
  payout.status = 'initiated';
  return payout;
}

/** Synthetic provider callback; outcome is chosen by the integrator. */
export function sandboxCallback(input: {
  workspaceId: string;
  credential: string | null;
  payoutId: string;
  outcome: 'succeeded' | 'failed';
}): SandboxPayout {
  assertSandboxCredential(input.credential);
  const payout = getOwned(input.workspaceId, input.payoutId);
  if (payout.status !== 'initiated') {
    throw new Error(`Callback not expected in status ${payout.status}`);
  }
  payout.status = input.outcome;
  payout.callbackReceivedAt = new Date().toISOString();
  return payout;
}

export function sandboxStatus(input: {
  workspaceId: string;
  credential: string | null;
  payoutId: string;
}): SandboxPayout {
  assertSandboxCredential(input.credential);
  return getOwned(input.workspaceId, input.payoutId);
}

/** Reset only this workspace's sandbox records; other workspaces untouched. */
export function sandboxReset(input: {
  workspaceId: string;
  credential: string | null;
}): { deleted: number } {
  assertSandboxCredential(input.credential);
  assertWorkspace(input.workspaceId);
  let deleted = 0;
  for (const [id, payout] of store) {
    if (payout.workspaceId === input.workspaceId) {
      store.delete(id);
      deleted += 1;
    }
  }
  return { deleted };
}

export function __sandboxStoreSizeForTests(): number {
  return store.size;
}
