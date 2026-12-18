export interface WorkspacePayoutPolicy {
  workspaceId: string;
  maxPerTransaction: number;
  maxDailyTotal: number;
  maxMonthlyTotal: number;
}

export interface WorkspacePayoutUsage {
  dailyUsed: number;
  monthlyUsed: number;
}

export type PolicyViolationCode =
  | 'invalid_amount'
  | 'exceeds_per_transaction'
  | 'exceeds_daily_limit'
  | 'exceeds_monthly_limit';

export interface PayoutLimitEvaluation {
  allowed: boolean;
  violations: PolicyViolationCode[];
  remainingDaily: number;
  remainingMonthly: number;
}

export function evaluateWorkspacePayoutLimit(
  policy: WorkspacePayoutPolicy,
  usage: WorkspacePayoutUsage,
  requestedAmount: number,
): PayoutLimitEvaluation {
  const remainingDaily = Math.max(0, policy.maxDailyTotal - usage.dailyUsed);
  const remainingMonthly = Math.max(
    0,
    policy.maxMonthlyTotal - usage.monthlyUsed,
  );
  const violations: PolicyViolationCode[] = [];

  if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
    violations.push('invalid_amount');
  } else {
    if (requestedAmount > policy.maxPerTransaction) {
      violations.push('exceeds_per_transaction');
    }
    if (usage.dailyUsed + requestedAmount > policy.maxDailyTotal) {
      violations.push('exceeds_daily_limit');
    }
    if (usage.monthlyUsed + requestedAmount > policy.maxMonthlyTotal) {
      violations.push('exceeds_monthly_limit');
    }
  }

  return {
    allowed: violations.length === 0,
    violations,
    remainingDaily,
    remainingMonthly,
  };
}
