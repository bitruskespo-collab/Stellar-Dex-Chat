import { describe, expect, it, vi } from 'vitest';
import {
  PAYOUT_API_CONTRACT_VERSION,
  PAYOUT_OPERATIONS,
  PayoutApiError,
  PayoutClient,
} from './index';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('generated payout client (#463)', () => {
  it('package contract version matches the generated contract', () => {
    expect(PAYOUT_API_CONTRACT_VERSION).toBe('1.1.0');
    expect(PAYOUT_OPERATIONS.map((o) => o.operationId)).toContain(
      'initiatePayout',
    );
  });

  it('pins API version, sends bearer auth and idempotency key', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse(200, {
        reference: 'pay-1', status: 'PENDING', amount: '100.00',
        currency: 'NGN', updatedAt: '2026-12-17T00:00:00Z',
      }),
    );
    const client = new PayoutClient({
      baseUrl: 'https://example.invalid/v1', apiKey: 'synthetic-key',
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    await client.initiatePayout(
      {
        txHash: 'synthetic', contractId: 'synthetic', amount: '100.00',
        currency: 'NGN', recipientAccount: '0000000000', bankCode: '000',
      },
      'synthetic-idempotency-key',
    );
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer synthetic-key');
    expect(headers['X-API-Version']).toBe('v1');
    expect(headers['Idempotency-Key']).toBe('synthetic-idempotency-key');
  });

  it('requires credentials and idempotency key', () => {
    expect(
      () => new PayoutClient({ baseUrl: 'https://x.invalid', apiKey: '' }),
    ).toThrow(/apiKey/);
    const client = new PayoutClient({
      baseUrl: 'https://x.invalid', apiKey: 'synthetic',
    });
    expect(() =>
      client.initiatePayout(
        {
          txHash: 's', contractId: 's', amount: '1', currency: 'USD',
          recipientAccount: '0', bankCode: '0',
        },
        '',
      ),
    ).toThrow(/idempotencyKey/);
  });

  it('surfaces HTTP failures without echoing provider bodies', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse(406, { detail: 'provider-internal-detail' }),
    );
    const client = new PayoutClient({
      baseUrl: 'https://example.invalid/v1', apiKey: 'synthetic-key',
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    await expect(client.getPayoutStatus('pay-1')).rejects.toBeInstanceOf(
      PayoutApiError,
    );
    await expect(client.getPayoutStatus('pay-1')).rejects.not.toThrow(
      /provider-internal-detail/,
    );
  });
});
