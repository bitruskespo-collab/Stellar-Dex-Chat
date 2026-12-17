import { describe, it, expect } from 'vitest';
import {
  assertNotSandboxCredential,
  sandboxQuote, sandboxInitiate, sandboxCallback, sandboxStatus, sandboxReset,
} from './sandboxPayout';

const cred = 'sbx_synthetic_credential';
describe('sandbox payout API environment (#479)', () => {
  it('runs quote -> initiate -> callback -> status with synthetic data', () => {
    const q = sandboxQuote({ workspaceId: 'ws_a', credential: cred, amountMinor: 10000, currency: 'ngn' });
    expect(q.environment).toBe('sandbox');
    expect(sandboxInitiate({ workspaceId: 'ws_a', credential: cred, payoutId: q.id }).status).toBe('initiated');
    expect(sandboxCallback({ workspaceId: 'ws_a', credential: cred, payoutId: q.id, outcome: 'succeeded' }).status).toBe('succeeded');
    expect(sandboxStatus({ workspaceId: 'ws_a', credential: cred, payoutId: q.id }).status).toBe('succeeded');
  });
  it('refuses production credentials here and sandbox credentials in production', () => {
    expect(() => sandboxQuote({ workspaceId: 'ws_a', credential: 'sk_live_x', amountMinor: 1, currency: 'NGN' })).toThrow(/sbx_/);
    expect(() => assertNotSandboxCredential(cred)).toThrow(/cannot reach production/);
  });
  it('isolates workspaces and reset has no cross-environment side effects', () => {
    const a = sandboxQuote({ workspaceId: 'ws_a', credential: cred, amountMinor: 500, currency: 'NGN' });
    const b = sandboxQuote({ workspaceId: 'ws_b', credential: cred, amountMinor: 500, currency: 'NGN' });
    expect(() => sandboxStatus({ workspaceId: 'ws_b', credential: cred, payoutId: a.id })).toThrow(/not found/);
    expect(sandboxReset({ workspaceId: 'ws_a', credential: cred }).deleted).toBeGreaterThan(0);
    expect(sandboxStatus({ workspaceId: 'ws_b', credential: cred, payoutId: b.id }).id).toBe(b.id);
  });
});
