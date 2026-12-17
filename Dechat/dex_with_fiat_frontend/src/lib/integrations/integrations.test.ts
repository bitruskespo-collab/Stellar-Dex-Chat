import { describe, it, expect, beforeEach } from 'vitest';
import { resolveIntegrationEnvironment, EnvironmentSelectionError } from './environment';
import { recordDiagnostic, getDiagnostic, classifyError, __resetDiagnosticsForTests } from './diagnostics';

describe('explicit environment selection (#484)', () => {
  it('requires an environment', () => {
    expect(() => resolveIntegrationEnvironment({})).toThrow(EnvironmentSelectionError);
  });
  it('rejects invalid environments', () => {
    expect(() => resolveIntegrationEnvironment({ environment: 'staging' })).toThrow(/Invalid environment/);
  });
  it('labels sandbox and production distinctly', () => {
    expect(resolveIntegrationEnvironment({ environment: 'sandbox' }).label).toMatch(/SANDBOX/);
    expect(resolveIntegrationEnvironment({ environment: 'production' }).label).toMatch(/PRODUCTION/);
    expect(resolveIntegrationEnvironment({ environment: 'sandbox' }).baseUrl)
      .not.toBe(resolveIntegrationEnvironment({ environment: 'production' }).baseUrl);
  });
  it('fails fast on mixed base URL', () => {
    expect(() => resolveIntegrationEnvironment({
      environment: 'sandbox', baseUrl: 'https://api.stellar-dex-chat.org/v1',
    })).toThrow(/Mixed environment/);
  });
  it('fails fast on mixed credentials', () => {
    expect(() => resolveIntegrationEnvironment({ environment: 'sandbox', apiKey: 'sk_live_x' })).toThrow(/Mixed/);
    expect(() => resolveIntegrationEnvironment({ environment: 'production', apiKey: 'sbx_x' })).toThrow(/Mixed/);
  });
});

describe('privacy-safe diagnostics (#486)', () => {
  beforeEach(() => __resetDiagnosticsForTests());
  const base = {
    correlationId: 'cid-1', workspaceId: 'ws-1', environment: 'sandbox' as const,
    operation: 'payouts.initiate', outcome: 'failed' as const, httpStatus: 502,
    startedAt: new Date().toISOString(), completedAt: new Date().toISOString(),
  };
  it('redacts credentials, bank details, and raw payloads', () => {
    const r = recordDiagnostic({ ...base, context: {
      currency: 'NGN', apiKey: 'sk_live_secret', accountNumber: '0123456789',
      rawProviderPayload: '{"secret":true}',
    } });
    expect(r.context).toEqual({ currency: 'NGN' });
    expect(JSON.stringify(r)).not.toContain('sk_live_secret');
    expect(JSON.stringify(r)).not.toContain('0123456789');
    expect(r.errorClass).toBe('provider');
  });
  it('enforces workspace ownership without leaking existence', () => {
    recordDiagnostic(base);
    expect(getDiagnostic('cid-1', 'ws-1')?.correlationId).toBe('cid-1');
    expect(getDiagnostic('cid-1', 'ws-other')).toBeNull();
    expect(getDiagnostic('missing', 'ws-1')).toBeNull();
  });
  it('classifies safe error classes', () => {
    expect(classifyError(200)).toBe('none');
    expect(classifyError(403)).toBe('authorization');
    expect(classifyError(429)).toBe('rate_limit');
    expect(classifyError(400)).toBe('validation');
    expect(classifyError(500)).toBe('internal');
  });
});
