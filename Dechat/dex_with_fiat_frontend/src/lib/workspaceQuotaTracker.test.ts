import { describe, expect, it } from 'vitest';

import { WorkspaceQuotaTracker } from './workspaceQuotaTracker';

describe('workspaceQuotaTracker', () => {
  it('tracks usage per workspace/provider and transitions ok -> warning -> exceeded', () => {
    const tracker = new WorkspaceQuotaTracker(0.8);

    const first = tracker.recordConsumption('ws-1', 'Paystack', 50, 100);
    expect(first.status).toBe('ok');
    expect(first.remaining).toBe(50);

    const second = tracker.recordConsumption('ws-1', 'paystack', 30, 100);
    expect(second.status).toBe('warning');
    expect(second.used).toBe(80);

    const third = tracker.recordConsumption('ws-1', 'paystack', 25, 100);
    expect(third.status).toBe('exceeded');
    expect(third.remaining).toBe(0);
  });

  it('isolates quota accounting across workspaces', () => {
    const tracker = new WorkspaceQuotaTracker();
    tracker.recordConsumption('ws-1', 'paystack', 90, 100);
    const other = tracker.recordConsumption('ws-2', 'paystack', 10, 100);
    expect(other.used).toBe(10);
    expect(other.status).toBe('ok');
  });
});
