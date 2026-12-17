/**
 * Explicit environment selection for integration tooling (#484).
 * A client must name its environment before any financial request;
 * missing, invalid, or mixed configuration fails fast.
 */
export type IntegrationEnvironment = 'sandbox' | 'production';

export const ENVIRONMENT_BASE_URLS: Record<IntegrationEnvironment, { label: string; baseUrl: string }> = {
  production: { label: 'PRODUCTION (live money)', baseUrl: 'https://api.stellar-dex-chat.org/v1' },
  sandbox: { label: 'SANDBOX (synthetic, no live money)', baseUrl: 'https://staging-api.stellar-dex-chat.org/v1' },
};

export class EnvironmentSelectionError extends Error {
  readonly code = 'ENVIRONMENT_SELECTION_ERROR';
  constructor(message: string) { super(message); this.name = 'EnvironmentSelectionError'; }
}

export interface IntegrationClientConfig {
  environment?: string;
  baseUrl?: string;
  apiKey?: string;
}

function isLiveKey(key: string): boolean {
  return key.startsWith('sk_live_') || key.startsWith('live_') || key.includes('_live_');
}
function isSandboxKey(key: string): boolean {
  return key.startsWith('sbx_') || key.startsWith('sk_test_') || key.startsWith('test_');
}

export function resolveIntegrationEnvironment(config: IntegrationClientConfig): {
  environment: IntegrationEnvironment; label: string; baseUrl: string;
} {
  const raw = config.environment?.trim().toLowerCase();
  if (!raw) throw new EnvironmentSelectionError(
    'Environment selection is required: set environment to "sandbox" or "production" before submitting a financial request.');
  if (raw !== 'sandbox' && raw !== 'production') throw new EnvironmentSelectionError(
    `Invalid environment "${config.environment}": expected "sandbox" or "production".`);
  const environment = raw as IntegrationEnvironment;
  const expected = ENVIRONMENT_BASE_URLS[environment];

  if (config.baseUrl) {
    const given = config.baseUrl.replace(/\/$/, '');
    const other = ENVIRONMENT_BASE_URLS[environment === 'sandbox' ? 'production' : 'sandbox'];
    if (given === other.baseUrl) throw new EnvironmentSelectionError(
      `Mixed environment configuration: environment is "${environment}" but baseUrl points at ${other.label}. Refusing to start.`);
    if (given !== expected.baseUrl) throw new EnvironmentSelectionError(
      `baseUrl "${config.baseUrl}" does not match the ${expected.label} base URL ${expected.baseUrl}. Refusing to start.`);
  }
  if (config.apiKey) {
    if (environment === 'sandbox' && isLiveKey(config.apiKey)) throw new EnvironmentSelectionError(
      'Mixed environment configuration: a live credential was supplied for the sandbox environment. Refusing to start.');
    if (environment === 'production' && isSandboxKey(config.apiKey)) throw new EnvironmentSelectionError(
      'Mixed environment configuration: a sandbox credential was supplied for the production environment. Refusing to start.');
  }
  return { environment, label: expected.label, baseUrl: expected.baseUrl };
}
