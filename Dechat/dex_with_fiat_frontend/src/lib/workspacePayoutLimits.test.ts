import { describe, expect, it } from 'vitest';

import {
  evaluateWorkspacePayoutLimit,
  type WorkspacePayoutPolicy,
} from './workspacePayoutLimits';

describe('workspacePayoutLimits', () => {
  const policy: WorkspacePayoutPolicy = {
    workspaceId: 'ws-treasury-1',
    maxPerTransaction: 5_000,
    maxDailyTotal: 10_000,
    maxMonthlyTotal: 50_000,
  };

  it('allows payouts within all configured limits', () => {
    const result = evaluateWorkspacePayoutLimit(
      policy,
      { dailyUsed: 2_000, monthlyUsed: 12_000 },
      3_000,
    );

    expect(result).toEqual({
      allowed: true,
      violations: [],
      remainingDaily: 8_000,
      remainingMonthly: 38_000,
    });
  });

  it('reports every violated policy threshold', () => {
    const result = evaluateWorkspacePayoutLimit(
      policy,
      { dailyUsed: 9_000, monthlyUsed: 48_000 },
      6_000,
    );

    expect(result.allowed).toBe(false);
    expect(result.violations).toEqual([
      'exceeds_per_transaction',
      'exceeds_daily_limit',
      'exceeds_monthly_limit',
    ]);
  });

  it('rejects non-positive amounts', () => {
    const result = evaluateWorkspacePayoutLimit(
      policy,
      { dailyUsed: 0, monthlyUsed: 0 },
      0,
    );
    expect(result.allowed).toBe(false);
    expect(result.violations).toEqual(['invalid_amount']);
  });
});
