import { describe, expect, it } from 'vitest';

import { detectDuplicateBatchRows } from './payoutBatchDuplicates';

describe('payoutBatchDuplicates', () => {
  it('flags normalized duplicate rows with their row numbers', () => {
    const report = detectDuplicateBatchRows([
      {
        rowNumber: 1,
        beneficiaryAccount: '0123456789',
        bankCode: '058',
        amount: 100,
        currency: 'NGN',
        reference: 'INV-1',
      },
      {
        rowNumber: 2,
        beneficiaryAccount: '9999999999',
        bankCode: '044',
        amount: 250,
        currency: 'NGN',
        reference: 'INV-2',
      },
      {
        rowNumber: 3,
        beneficiaryAccount: ' 0123456789 ',
        bankCode: '058',
        amount: 100,
        currency: 'ngn',
        reference: 'inv-1',
      },
    ]);

    expect(report.hasDuplicates).toBe(true);
    expect(report.duplicateRowCount).toBe(1);
    expect(report.groups).toHaveLength(1);
    expect(report.groups[0].rowNumbers).toEqual([1, 3]);
  });

  it('returns clean report when all rows are distinct', () => {
    const report = detectDuplicateBatchRows([
      {
        rowNumber: 1,
        beneficiaryAccount: '0123456789',
        bankCode: '058',
        amount: 100,
        currency: 'NGN',
      },
    ]);

    expect(report.hasDuplicates).toBe(false);
    expect(report.duplicateRowCount).toBe(0);
    expect(report.groups).toEqual([]);
  });
});
