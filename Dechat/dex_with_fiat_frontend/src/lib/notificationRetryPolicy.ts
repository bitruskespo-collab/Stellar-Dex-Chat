export interface NotificationRetryConfig {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

export interface NotificationDeliveryDecision {
  action: 'retry' | 'dead_letter';
  nextAttempt: number;
  delayMs: number;
  reason: string;
}

export const DEFAULT_RETRY_CONFIG: NotificationRetryConfig = {
  maxAttempts: 5,
  baseDelayMs: 1_000,
  maxDelayMs: 60_000,
};

export function evaluateNotificationFailure(
  attemptCount: number,
  errorReason: string,
  config: NotificationRetryConfig = DEFAULT_RETRY_CONFIG,
): NotificationDeliveryDecision {
  if (attemptCount >= config.maxAttempts) {
    return {
      action: 'dead_letter',
      nextAttempt: attemptCount,
      delayMs: 0,
      reason: `Max attempts (${config.maxAttempts}) reached: ${errorReason}`,
    };
  }

  const exponent = Math.max(0, attemptCount - 1);
  const rawDelay = config.baseDelayMs * 2 ** exponent;
  const delayMs = Math.min(rawDelay, config.maxDelayMs);

  return {
    action: 'retry',
    nextAttempt: attemptCount + 1,
    delayMs,
    reason: errorReason,
  };
}
