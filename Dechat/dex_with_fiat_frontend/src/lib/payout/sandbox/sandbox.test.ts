import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildExplorerModel,
  checkSandboxAccess,
  PAYOUT_API_CONTRACT_DESCRIPTOR,
  PAYOUT_API_CONTRACT_VERSION,
  runSandboxScenario,
  SandboxDataset,
  SANDBOX_SCENARIOS,
  SANDBOX_SCENARIO_NAMES,
  sanitizeExplorerInput,
  scenarioStateAt,
  seedSandboxData,
} from './index';

const DEV = { NODE_ENV: 'development' };
const PROD = { NODE_ENV: 'production' };

afterEach(() => vi.unstubAllEnvs());

describe('#480 deterministic provider scenarios', () => {
  it.each(SANDBOX_SCENARIO_NAMES)(
    '%s produces its documented state sequence, deterministically',
    (name) => {
      const a = runSandboxScenario(name, 'key-123', DEV);
      const b = runSandboxScenario(name, 'key-123', DEV);
      expect(a).toEqual(b);
      expect(a.sequence).toEqual(
        SANDBOX_SCENARIOS[name].steps.map((s) => ({ ...s })),
      );
      expect(a.sequence[0].state).toBe('PENDING');
      expect(a.terminalState).toBe(SANDBOX_SCENARIOS[name].terminalState);
      const times = a.sequence.map((s) => s.atSeconds);
      expect(times).toEqual([...times].sort((x, y) => x - y));
    },
  );

  it('timeout-ambiguity requires reconciliation, never blind retry', () => {
    const run = runSandboxScenario('timeout-ambiguity', 'k', DEV);
    const last = run.sequence.at(-1)!;
    expect(last.state).toBe('UNKNOWN');
    expect(last.requiresReconciliation).toBe(true);
    expect(scenarioStateAt('delayed-completion', 1000).state).toBe('PROCESSING');
    expect(scenarioStateAt('delayed-completion', 3600).state).toBe('SUCCESS');
  });

  it('scenario selection is sandbox-only', () => {
    expect(() => runSandboxScenario('success', 'k', PROD)).toThrow(/disabled/i);
    expect(() =>
      runSandboxScenario('success', 'k', {
        ...PROD,
        PAYOUT_SANDBOX_ENABLED: 'true',
        PAYOUT_SANDBOX_TOKEN: 'sk_test_sandbox',
      }),
    ).toThrow(/disabled|token/i);
    expect(
      runSandboxScenario(
        'success',
        'k',
        {
          ...PROD,
          PAYOUT_SANDBOX_ENABLED: 'true',
          PAYOUT_SANDBOX_TOKEN: 'sk_test_sandbox',
        },
        'sk_test_sandbox',
      ).terminalState,
    ).toBe('SUCCESS');
    expect(() => runSandboxScenario('success', '  ', DEV)).toThrow(
      /idempotencyKey/,
    );
  });
});

describe('#481 resettable sandbox dataset', () => {
  it('reset restores the synthetic seed and is auditable', async () => {
    const ds = new SandboxDataset();
    ds.addPayout('run-a', {
      reference: 'extra',
      beneficiaryId: 'ben_sandbox_ada',
      amount: '5.00',
      currency: 'NGN',
      status: 'PENDING',
      synthetic: true,
    });
    const audit = await ds.reset('run-a', 'integrator-1', DEV);
    expect(ds.get('run-a')).toEqual(seedSandboxData());
    expect(audit).toMatchObject({
      namespace: 'run-a',
      actor: 'integrator-1',
      generation: 1,
      removed: { payouts: 2 },
    });
    expect(ds.auditLog('run-a')).toHaveLength(1);
  });

  it('namespace isolation: resetting one namespace leaves others intact', async () => {
    const ds = new SandboxDataset();
    ds.addPayout('run-b', {
      reference: 'keep-me',
      beneficiaryId: 'ben_sandbox_kojo',
      amount: '7.00',
      currency: 'USD',
      status: 'PENDING',
      synthetic: true,
    });
    await ds.reset('run-a', 'integrator-1', DEV);
    expect(ds.get('run-b').payouts.map((p) => p.reference)).toContain('keep-me');
  });

  it('concurrent resets are serialized with monotonic generations', async () => {
    const ds = new SandboxDataset();
    const audits = await Promise.all([
      ds.reset('run-c', 'a', DEV),
      ds.reset('run-c', 'b', DEV),
      ds.reset('run-c', 'c', DEV),
    ]);
    expect(audits.map((a) => a.generation)).toEqual([1, 2, 3]);
    expect(ds.get('run-c')).toEqual(seedSandboxData());
    expect(ds.auditLog('run-c')).toHaveLength(3);
  });

  it('cannot reset production or run unprotected in production', async () => {
    const ds = new SandboxDataset();
    await expect(ds.reset('production', 'a', DEV)).rejects.toThrow(/Production/);
    await expect(ds.reset('run-a', 'a', PROD)).rejects.toThrow(/disabled/i);
    await expect(ds.reset('../escape', 'a', DEV)).rejects.toThrow(/namespace/);
  });
});

describe('#483 contract explorer', () => {
  it('is derived from the published OpenAPI schema at the current version', () => {
    const yaml = readFileSync(
      join(process.cwd(), '../../docs/api/payout-openapi.yaml'),
      'utf8',
    );
    expect(yaml).toContain(`version: ${PAYOUT_API_CONTRACT_VERSION}`);
    const model = buildExplorerModel(PAYOUT_API_CONTRACT_DESCRIPTOR);
    expect(model.contractVersion).toBe(PAYOUT_API_CONTRACT_VERSION);
    expect(model.persistSecrets).toBe(false);
    expect(model.operations.map((o) => o.operationId)).toEqual([
      'getPayoutStatus',
      'initiatePayout',
    ]);
    // Every descriptor path must exist in the published schema (no drift).
    for (const op of model.operations) expect(yaml).toContain(`${op.path}:`);
  });

  it('rejects a stale contract version', () => {
    expect(() =>
      buildExplorerModel({
        info: { title: 'x', version: '0.0.1' },
        paths: {},
      }),
    ).toThrow(/version mismatch/);
  });

  it('never persists or echoes entered secrets', () => {
    const cleaned = sanitizeExplorerInput({
      apiKey: 'sk_test_abc123',
      note: 'Bearer sk_live_should_not_appear',
      amount: '1000.00',
    });
    expect(JSON.stringify(cleaned)).not.toContain('abc123');
    expect(JSON.stringify(cleaned)).not.toContain('sk_live_should_not_appear');
    expect(cleaned.amount).toBe('1000.00');
  });

  it('route access: disabled in production, protected when enabled', async () => {
    const { GET } = await import('@/app/api/sandbox/explorer/route');
    const req = (token?: string) =>
      ({
        headers: new Headers(token ? { 'x-sandbox-token': token } : {}),
      }) as never;

    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('PAYOUT_SANDBOX_ENABLED', '');
    expect((await GET(req())).status).toBe(404);

    vi.stubEnv('PAYOUT_SANDBOX_ENABLED', 'true');
    vi.stubEnv('PAYOUT_SANDBOX_TOKEN', 'sk_test_sandbox');
    expect((await GET(req())).status).toBe(403);
    expect((await GET(req('wrong'))).status).toBe(403);
    const ok = await GET(req('sk_test_sandbox'));
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.explorer.contractVersion).toBe(PAYOUT_API_CONTRACT_VERSION);
    expect(JSON.stringify(body)).not.toContain('sk_test_sandbox');

    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('PAYOUT_SANDBOX_TOKEN', '');
    expect((await GET(req())).status).toBe(200);
  });

  it('guard refuses live credentials outright', () => {
    expect(() => checkSandboxAccess(DEV, 'sk_live_nope')).toThrow(/Live/);
  });
});
