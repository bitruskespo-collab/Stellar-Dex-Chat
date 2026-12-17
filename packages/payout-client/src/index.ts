import {
  PAYOUT_API_CONTRACT_VERSION,
  type InitiatePayoutRequest,
  type PayoutResponse,
} from './generated';

export * from './generated';

export interface PayoutClientOptions {
  baseUrl: string;
  /** Bearer credential supplied by the integrator; never logged. */
  apiKey: string;
  fetchFn?: typeof fetch;
}

export class PayoutApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'PayoutApiError';
  }
}

/**
 * Typed client for the versioned payout contract. The package version maps
 * to PAYOUT_API_CONTRACT_VERSION; requests pin the contract major version
 * via X-API-Version so incompatible contract changes fail loudly (406)
 * instead of silently mis-parsing.
 */
export class PayoutClient {
  readonly contractVersion = PAYOUT_API_CONTRACT_VERSION;
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: PayoutClientOptions) {
    if (!options.baseUrl) throw new Error('baseUrl is required');
    if (!options.apiKey) throw new Error('apiKey is required');
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.apiKey = options.apiKey;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  private async request<T>(
    method: string,
    path: string,
    init: { body?: unknown; idempotencyKey?: string } = {},
  ): Promise<T> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      'X-API-Version': `v${this.contractVersion.split('.')[0]}`,
      Accept: 'application/json',
    };
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    if (init.idempotencyKey) headers['Idempotency-Key'] = init.idempotencyKey;
    const response = await this.fetchFn(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    if (!response.ok) {
      // Do not echo response bodies that may contain provider detail.
      throw new PayoutApiError(
        response.status,
        `payout API request failed with status ${response.status}`,
      );
    }
    return (await response.json()) as T;
  }

  initiatePayout(
    request: InitiatePayoutRequest,
    idempotencyKey: string,
  ): Promise<PayoutResponse> {
    if (!idempotencyKey) throw new Error('idempotencyKey is required');
    return this.request<PayoutResponse>('POST', '/payouts/initiate', {
      body: request,
      idempotencyKey,
    });
  }

  getPayoutStatus(reference: string): Promise<PayoutResponse> {
    return this.request<PayoutResponse>(
      'GET',
      `/payouts/${encodeURIComponent(reference)}/status`,
    );
  }
}
