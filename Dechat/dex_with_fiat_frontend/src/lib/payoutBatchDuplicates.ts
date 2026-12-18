export interface PayoutBatchPreviewRow {
  rowNumber: number;
  beneficiaryAccount: string;
  bankCode: string;
  amount: number;
  currency: string;
  reference?: string;
}

export interface DuplicateRowGroup {
  signature: string;
  rowNumbers: number[];
}

export interface DuplicateDetectionReport {
  hasDuplicates: boolean;
  duplicateRowCount: number;
  groups: DuplicateRowGroup[];
}

function buildRowSignature(row: PayoutBatchPreviewRow): string {
  return [
    row.beneficiaryAccount.replace(/\s+/g, '').trim(),
    row.bankCode.trim().toUpperCase(),
    row.amount.toFixed(2),
    row.currency.trim().toUpperCase(),
    (row.reference ?? '').trim().toLowerCase(),
  ].join('|');
}

export function detectDuplicateBatchRows(
  rows: readonly PayoutBatchPreviewRow[],
): DuplicateDetectionReport {
  const grouped = new Map<string, number[]>();
  for (const row of rows) {
    const sig = buildRowSignature(row);
    const list = grouped.get(sig) ?? [];
    list.push(row.rowNumber);
    grouped.set(sig, list);
  }

  const groups: DuplicateRowGroup[] = [];
  let duplicateRowCount = 0;

  for (const [signature, rowNumbers] of grouped.entries()) {
    if (rowNumbers.length > 1) {
      groups.push({ signature, rowNumbers });
      duplicateRowCount += rowNumbers.length - 1;
    }
  }

  return {
    hasDuplicates: groups.length > 0,
    duplicateRowCount,
    groups,
  };
}
