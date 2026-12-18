export type BatchRowExecutionStatus = 'pending' | 'succeeded' | 'failed';

export interface BatchRowIdentity {
  workspaceId: string;
  batchId: string;
  rowIndex: number;
  beneficiaryAccount: string;
  amountMinorUnits: number;
  currency: string;
}

export interface BatchRowLedgerEntry {
  key: string;
  status: BatchRowExecutionStatus;
  attempts: number;
}

export function deriveBatchRowIdempotencyKey(row: BatchRowIdentity): string {
  return [
    row.workspaceId.trim(),
    row.batchId.trim(),
    String(row.rowIndex),
    row.beneficiaryAccount.replace(/\s+/g, '').trim(),
    String(row.amountMinorUnits),
    row.currency.trim().toUpperCase(),
  ].join(':');
}

export class BatchRowIdempotencyStore {
  private readonly entries = new Map<string, BatchRowLedgerEntry>();

  claimRow(row: BatchRowIdentity): {
    key: string;
    shouldExecute: boolean;
    entry: BatchRowLedgerEntry;
  } {
    const key = deriveBatchRowIdempotencyKey(row);
    const existing = this.entries.get(key);
    if (existing && existing.status !== 'failed') {
      return { key, shouldExecute: false, entry: { ...existing } };
    }

    const next: BatchRowLedgerEntry = {
      key,
      status: 'pending',
      attempts: (existing?.attempts ?? 0) + 1,
    };
    this.entries.set(key, next);
    return { key, shouldExecute: true, entry: { ...next } };
  }

  markResult(key: string, status: 'succeeded' | 'failed'): void {
    const existing = this.entries.get(key);
    if (!existing) {
      return;
    }
    this.entries.set(key, { ...existing, status });
  }
}
