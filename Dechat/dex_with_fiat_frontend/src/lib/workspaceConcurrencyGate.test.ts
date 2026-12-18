import { describe, expect, it } from 'vitest';

import { WorkspaceConcurrencyGate } from './workspaceConcurrencyGate';

describe('workspaceConcurrencyGate', () => {
  it('enforces per-workspace concurrency limit and releases slots cleanly', () => {
    const gate = new WorkspaceConcurrencyGate(2, 10_000);

    expect(gate.tryAcquire('ws-1', 'sub-1', 1_000)).toEqual({
      acquired: true,
      activeCount: 1,
    });
    expect(gate.tryAcquire('ws-1', 'sub-2', 1_000)).toEqual({
      acquired: true,
      activeCount: 2,
    });
    expect(gate.tryAcquire('ws-1', 'sub-3', 1_000)).toEqual({
      acquired: false,
      activeCount: 2,
    });

    // Different workspace has its own independent slots
    expect(gate.tryAcquire('ws-2', 'sub-a', 1_000)).toEqual({
      acquired: true,
      activeCount: 1,
    });

    gate.release('ws-1', 'sub-1');
    expect(gate.tryAcquire('ws-1', 'sub-3', 1_000)).toEqual({
      acquired: true,
      activeCount: 2,
    });
  });

  it('reclaims expired leases automatically', () => {
    const gate = new WorkspaceConcurrencyGate(1, 5_000);
    expect(gate.tryAcquire('ws-1', 'sub-1', 1_000).acquired).toBe(true);
    expect(gate.tryAcquire('ws-1', 'sub-2', 6_000)).toEqual({
      acquired: true,
      activeCount: 1,
    });
  });
});
