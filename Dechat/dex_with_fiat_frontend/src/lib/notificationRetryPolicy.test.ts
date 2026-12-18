import { describe, expect, it } from 'vitest';

import { evaluateNotificationFailure } from './notificationRetryPolicy';

describe('notificationRetryPolicy', () => {
  it('schedules capped exponential backoff retries below maxAttempts', () => {
    const config = { maxAttempts: 4, baseDelayMs: 1_000, maxDelayMs: 3_000 };

    expect(evaluateNotificationFailure(1, 'timeout', config)).toEqual({
      action: 'retry',
      nextAttempt: 2,
      delayMs: 1_000,
      reason: 'timeout',
    });

    expect(evaluateNotificationFailure(3, 'timeout', config)).toEqual({
      action: 'retry',
      nextAttempt: 4,
      delayMs: 3_000,
      reason: 'timeout',
    });
  });

  it('routes notification to dead_letter once maxAttempts is reached', () => {
    const config = { maxAttempts: 3, baseDelayMs: 500, maxDelayMs: 5_000 };
    const decision = evaluateNotificationFailure(3, 'http_502', config);

    expect(decision.action).toBe('dead_letter');
    expect(decision.delayMs).toBe(0);
    expect(decision.reason).toContain('http_502');
  });
});
