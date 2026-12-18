import { describe, expect, it } from 'vitest';

import { explainPayoutDelay } from './payoutDelayExplainer';

describe('payoutDelayExplainer', () => {
  it('returns no delay on a regular weekday', () => {
    const wednesday = new Date('2026-07-08T10:00:00Z');
    const result = explainPayoutDelay(wednesday);
    expect(result.delayed).toBe(false);
    expect(result.reason).toBe('none');
    expect(result.nextBusinessDate).toBe('2026-07-08');
  });

  it('explains weekend delays and skips to Monday', () => {
    const saturday = new Date('2026-07-11T10:00:00Z');
    const result = explainPayoutDelay(saturday);
    expect(result.delayed).toBe(true);
    expect(result.reason).toBe('weekend');
    expect(result.nextBusinessDate).toBe('2026-07-13');
    expect(result.message).toContain('2026-07-13');
  });

  it('explains public holiday delays and skips consecutive holidays/weekends', () => {
    const friday = new Date('2026-07-10T10:00:00Z');
    const result = explainPayoutDelay(friday, [
      { date: '2026-07-10', name: 'Bank Holiday' },
    ]);
    expect(result.delayed).toBe(true);
    expect(result.reason).toBe('public_holiday');
    expect(result.nextBusinessDate).toBe('2026-07-13');
    expect(result.message).toContain('Bank Holiday');
  });
});
