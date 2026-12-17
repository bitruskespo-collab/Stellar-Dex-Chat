/**
 * @fileoverview Resettable integration sandbox data set. Issue #481.
 *
 * Synthetic users, beneficiaries, and payout records live in per-caller
 * namespaces inside this in-memory store only. Reset:
 * - affects only the caller's namespace (isolation),
 * - is serialized per namespace, so concurrent resets cannot interleave,
 * - appends an audit entry (who/when/counts, never secrets or PII),
 * - is refused in production unless the sandbox is explicitly enabled and
 *   token-protected (see guard.ts), and can never touch production data
 *   because no production store is referenced here at all.
 */

import { assertSandboxAllowed, type SandboxEnv } from './guard';

export interface SandboxUser {
  id: string;
  displayName: string;
  synthetic: true;
}
export interface SandboxBeneficiary {
  id: string;
  userId: string;
  accountNumber: string;
  bankCode: string;
  synthetic: true;
}
export interface SandboxPayoutRecord {
  reference: string;
  beneficiaryId: string;
  amount: string;
  currency: 'NGN' | 'USD' | 'EUR';
  status: 'PENDING' | 'PROCESSING' | 'SUCCESS' | 'FAILED';
  synthetic: true;
}
export interface SandboxNamespaceData {
  users: SandboxUser[];
  beneficiaries: SandboxBeneficiary[];
  payouts: SandboxPayoutRecord[];
}
export interface SandboxResetAuditEntry {
  namespace: string;
  actor: string;
  resetAt: string;
  removed: { users: number; beneficiaries: number; payouts: number };
  generation: number;
}

/** Deterministic synthetic seed, identical after every reset. */
export function seedSandboxData(): SandboxNamespaceData {
  return {
    users: [
      { id: 'user_sandbox_ada', displayName: 'Ada Synthetic', synthetic: true },
      { id: 'user_sandbox_kojo', displayName: 'Kojo Synthetic', synthetic: true },
    ],
    beneficiaries: [
      {
        id: 'ben_sandbox_ada',
        userId: 'user_sandbox_ada',
        accountNumber: '0123456789',
        bankCode: '058',
        synthetic: true,
      },
      {
        id: 'ben_sandbox_kojo',
        userId: 'user_sandbox_kojo',
        accountNumber: '0987654321',
        bankCode: '011',
        synthetic: true,
      },
    ],
    payouts: [
      {
        reference: 'sandbox_seed_payout_1',
        beneficiaryId: 'ben_sandbox_ada',
        amount: '1000.00',
        currency: 'NGN',
        status: 'SUCCESS',
        synthetic: true,
      },
    ],
  };
}

const NAMESPACE_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

export function assertValidNamespace(namespace: string): void {
  if (!NAMESPACE_PATTERN.test(namespace)) {
    throw new Error(
      'Invalid sandbox namespace: use 1-64 letters, digits, "-" or "_".',
    );
  }
  if (/^(prod|production|live)$/i.test(namespace)) {
    throw new Error('Production namespaces can never be sandbox-reset.');
  }
}

export class SandboxDataset {
  private namespaces = new Map<string, SandboxNamespaceData>();
  private generations = new Map<string, number>();
  private audit: SandboxResetAuditEntry[] = [];
  private locks = new Map<string, Promise<unknown>>();

  /** Read (seeding on first access) a namespace. Returns a deep copy. */
  get(namespace: string): SandboxNamespaceData {
    assertValidNamespace(namespace);
    if (!this.namespaces.has(namespace)) {
      this.namespaces.set(namespace, seedSandboxData());
      this.generations.set(namespace, 0);
    }
    return structuredClone(this.namespaces.get(namespace)!);
  }

  /** Add a synthetic payout record (integration runs between resets). */
  addPayout(namespace: string, payout: SandboxPayoutRecord): void {
    assertValidNamespace(namespace);
    this.get(namespace);
    this.namespaces.get(namespace)!.payouts.push({ ...payout, synthetic: true });
  }

  /**
   * Reset one namespace to the deterministic seed. Concurrent resets of the
   * same namespace run one-at-a-time; other namespaces are untouched.
   */
  async reset(
    namespace: string,
    actor: string,
    env: SandboxEnv = process.env,
    presentedToken?: string | null,
    now: () => Date = () => new Date(),
  ): Promise<SandboxResetAuditEntry> {
    assertValidNamespace(namespace);
    assertSandboxAllowed(env, presentedToken);
    if (!actor.trim()) throw new Error('actor is required for auditable reset.');

    const run = async (): Promise<SandboxResetAuditEntry> => {
      const before = this.get(namespace);
      const generation = (this.generations.get(namespace) ?? 0) + 1;
      this.namespaces.set(namespace, seedSandboxData());
      this.generations.set(namespace, generation);
      const entry: SandboxResetAuditEntry = {
        namespace,
        actor,
        resetAt: now().toISOString(),
        removed: {
          users: before.users.length,
          beneficiaries: before.beneficiaries.length,
          payouts: before.payouts.length,
        },
        generation,
      };
      this.audit.push(entry);
      return { ...entry, removed: { ...entry.removed } };
    };

    const previous = this.locks.get(namespace) ?? Promise.resolve();
    const next = previous.then(run, run);
    this.locks.set(
      namespace,
      next.catch(() => undefined),
    );
    return next;
  }

  auditLog(namespace?: string): SandboxResetAuditEntry[] {
    return this.audit
      .filter((e) => !namespace || e.namespace === namespace)
      .map((e) => ({ ...e, removed: { ...e.removed } }));
  }
}

/** Process-wide sandbox dataset (in-memory; never production data). */
export const sandboxDataset = new SandboxDataset();
