/**
 * Privacy-safe notification delivery metrics (#457).
 *
 * Only bounded enum labels are emitted. Addresses, message bodies and
 * provider credentials are never copied into a metric, even if a caller
 * passes them in.
 */

export const DELIVERY_CHANNELS = ['in_app', 'email', 'push', 'unknown'] as const;
export const DELIVERY_OUTCOMES = [
  'accepted',
  'retried',
  'failed',
  'suppressed',
] as const;
export const DELIVERY_REASONS = [
  'none',
  'quiet_hours',
  'unsubscribed',
  'not_opted_in',
  'permission_denied',
  'provider_error',
  'invalid_recipient',
  'rate_limited',
  'unknown',
] as const;

export type DeliveryChannel = (typeof DELIVERY_CHANNELS)[number];
export type DeliveryOutcome = (typeof DELIVERY_OUTCOMES)[number];
export type DeliveryReason = (typeof DELIVERY_REASONS)[number];

export interface DeliveryMetric {
  channel: DeliveryChannel;
  outcome: DeliveryOutcome;
  reason: DeliveryReason;
  /** Retry attempt, clamped to a bounded range. */
  attempt: number;
}

export interface DeliveryOutcomeInput {
  channel?: string;
  outcome?: string;
  reason?: string;
  attempt?: number;
  // Callers may hold sensitive values; they are accepted here only so
  // they can be provably dropped, never emitted.
  address?: string;
  recipient?: string;
  message?: string;
  body?: string;
  providerCredential?: string;
  [key: string]: unknown;
}

function bounded<T extends readonly string[]>(
  allowed: T,
  value: string | undefined,
  fallback: T[number],
): T[number] {
  return value && (allowed as readonly string[]).includes(value)
    ? (value as T[number])
    : fallback;
}

/** Build a metric containing only bounded, non-sensitive labels. */
export function toDeliveryMetric(input: DeliveryOutcomeInput): DeliveryMetric {
  return {
    channel: bounded(DELIVERY_CHANNELS, input.channel, 'unknown'),
    outcome: bounded(DELIVERY_OUTCOMES, input.outcome, 'failed'),
    reason: bounded(DELIVERY_REASONS, input.reason, 'unknown'),
    attempt: Math.min(10, Math.max(0, Math.floor(input.attempt ?? 0) || 0)),
  };
}

export type DeliveryMetricSink = (metric: DeliveryMetric) => void;

/** Record one outcome through a sink; returns the sanitized metric. */
export function recordDeliveryOutcome(
  input: DeliveryOutcomeInput,
  sink?: DeliveryMetricSink,
): DeliveryMetric {
  const metric = toDeliveryMetric(input);
  sink?.(metric);
  return metric;
}

/** In-memory aggregator keyed only by the bounded labels. */
export class DeliveryMetricsAggregator {
  private counts = new Map<string, number>();

  record(input: DeliveryOutcomeInput): DeliveryMetric {
    const metric = toDeliveryMetric(input);
    const key = `${metric.channel}|${metric.outcome}|${metric.reason}`;
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
    return metric;
  }

  snapshot(): Array<DeliveryMetric & { count: number }> {
    return [...this.counts.entries()].map(([key, count]) => {
      const [channel, outcome, reason] = key.split('|') as [
        DeliveryChannel,
        DeliveryOutcome,
        DeliveryReason,
      ];
      return { channel, outcome, reason, attempt: 0, count };
    });
  }

  total(outcome?: DeliveryOutcome): number {
    return this.snapshot()
      .filter((row) => !outcome || row.outcome === outcome)
      .reduce((sum, row) => sum + row.count, 0);
  }
}
