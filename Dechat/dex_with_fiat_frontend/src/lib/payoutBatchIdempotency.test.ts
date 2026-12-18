import { describe, expect, it } from 'vitest';

import {
  BatchRowIdempotencyStore,
  deriveBatchRowIdempotencyKey,
  type BatchRowIdentity,
} from './payoutBatchIdempotency';

describe('payoutBatchIdempotency', () => {
  const row: BatchRowIdentity = {
    workspaceId: 'ws-1',
    batchId: 'batch-42',
    rowIndex: 0,
    beneficiaryAccount: '0123456789',
    amountMinorUnits: 50000,
    currency: 'ngn',
  };

  it('prevents duplicate execution for pending or succeeded rows', () => {
    const store = new BatchRowIdempotencyStore();
    const first = store.claimRow(row);
    expect(first.shouldExecute).toBe(true);
    expect(first.entry.attempts).toBe(1);

    const whilePending = store.claimRow(row);
    expect(whilePending.shouldExecute).toBe(false);

    store.markResult(first.key, 'succeeded');
    const afterSuccess = store.claimRow(row);
    expect(afterSuccess.shouldExecute).toBe(false);
  });

  it('allows retry when a row previously failed', () => {
    const store = new BatchRowIdempotencyStore();
    const first = store.claimRow(row);
    store.markResult(first.key, 'failed');

    const retry = store.claimRow(row);
    expect(retry.shouldExecute).toBe(true);
    expect(retry.entry.attempts).toBe(2);
    expect(deriveBatchRowIdempotencyKey(row)).toBe(first.key);
  });
});
