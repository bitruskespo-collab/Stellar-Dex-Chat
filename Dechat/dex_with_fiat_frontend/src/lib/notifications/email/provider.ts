import 'server-only';

/**
 * Email delivery provider adapter (#453).
 *
 * Notification policy depends only on this typed interface; vendor-specific
 * APIs, credentials, and error shapes stay behind an adapter. Credentials
 * are injected server-side by the caller and never reach the client.
 */

export interface OutboundEmail {
  to: string;
  from: string;
  subject: string;
  textBody: string;
  headers?: Record<string, string>;
  /** Stable key so provider-side retries cannot duplicate a send. */
  idempotencyKey: string;
}

export type DeliveryOutcome =
  | { status: 'accepted'; providerMessageId: string }
  | { status: 'transient_failure'; reason: string; retryAfterMs?: number }
  | { status: 'permanent_rejection'; reason: string };

export interface EmailDeliveryProvider {
  readonly name: string;
  send(email: OutboundEmail): Promise<DeliveryOutcome>;
}

/** Normalize a vendor HTTP status into the shared outcome vocabulary. */
export function classifyHttpStatus(
  status: number,
  retryAfterSeconds?: number,
): DeliveryOutcome['status'] {
  if (status >= 200 && status < 300) return 'accepted';
  // 408/425/429 and 5xx are worth retrying; other 4xx will not succeed
  // unchanged (bad address, rejected content, auth/config errors).
  if (status === 408 || status === 425 || status === 429 || status >= 500) {
    void retryAfterSeconds;
    return 'transient_failure';
  }
  return 'permanent_rejection';
}

export interface HttpEmailProviderConfig {
  name: string;
  endpoint: string;
  /** Injected server-side only; never bundled or sent to the client. */
  apiKey: string;
  fetchImpl?: typeof fetch;
}

/**
 * Generic JSON-over-HTTPS adapter. Vendor payload mapping lives here so
 * callers and policy code never see vendor shapes.
 */
export function createHttpEmailProvider(
  config: HttpEmailProviderConfig,
): EmailDeliveryProvider {
  if (!config.apiKey) {
    throw new Error('Email provider API key must be injected server-side');
  }
  const doFetch = config.fetchImpl ?? fetch;
  return {
    name: config.name,
    async send(email: OutboundEmail): Promise<DeliveryOutcome> {
      let response: Response;
      try {
        response = await doFetch(config.endpoint, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${config.apiKey}`,
            'idempotency-key': email.idempotencyKey,
          },
          body: JSON.stringify({
            to: email.to,
            from: email.from,
            subject: email.subject,
            text: email.textBody,
            headers: email.headers ?? {},
          }),
        });
      } catch {
        return { status: 'transient_failure', reason: 'network_error' };
      }

      const outcome = classifyHttpStatus(response.status);
      if (outcome === 'accepted') {
        let providerMessageId = 'unknown';
        try {
          const data = (await response.json()) as { id?: string };
          if (data.id) providerMessageId = data.id;
        } catch {
          // Acceptance stands even if the vendor body is unparseable.
        }
        return { status: 'accepted', providerMessageId };
      }
      if (outcome === 'transient_failure') {
        const retryAfter = Number(response.headers.get('retry-after'));
        return {
          status: 'transient_failure',
          reason: `provider_http_${response.status}`,
          ...(Number.isFinite(retryAfter) && retryAfter > 0
            ? { retryAfterMs: retryAfter * 1000 }
            : {}),
        };
      }
      return {
        status: 'permanent_rejection',
        reason: `provider_http_${response.status}`,
      };
    },
  };
}

/**
 * Deterministic fake for contract tests and local development. Outcomes are
 * scripted per recipient (or a default), and every send is recorded.
 */
export class FakeEmailProvider implements EmailDeliveryProvider {
  readonly name = 'fake';
  readonly sent: OutboundEmail[] = [];
  private readonly scripted = new Map<string, DeliveryOutcome[]>();
  private counter = 0;

  script(recipient: string, outcomes: DeliveryOutcome[]): void {
    this.scripted.set(recipient.toLowerCase(), [...outcomes]);
  }

  async send(email: OutboundEmail): Promise<DeliveryOutcome> {
    this.sent.push(email);
    const queue = this.scripted.get(email.to.toLowerCase());
    if (queue && queue.length > 0) return queue.shift() as DeliveryOutcome;
    this.counter += 1;
    return { status: 'accepted', providerMessageId: `fake-${this.counter}` };
  }
}
