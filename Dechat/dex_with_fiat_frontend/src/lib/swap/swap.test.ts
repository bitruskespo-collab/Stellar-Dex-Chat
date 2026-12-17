import { describe, expect, it } from 'vitest';
import {
  bucketStartUtc,
  buildPriceSeries,
  paginatePriceSeries,
  validatePriceHistoryQuery,
} from './priceHistory';
import {
  decodeSwapOperation,
  loadSwapActivity,
  mergeSwapActivity,
  type HorizonOperationRecord,
} from './swapActivity';
import { buildSwapReceipt, renderSwapReceiptText, swapReceiptFilename } from './swapReceipt';

const ACCOUNT = 'GACCOUNTAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const ISSUER = 'GISSUERAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

describe('historical price charts (#384)', () => {
  const query = {
    asset: 'XLM',
    quoteCurrency: 'usd',
    interval: '1d' as const,
    from: '2026-03-07T12:00:00.000Z', // US DST spring-forward weekend
    to: '2026-03-11T00:00:00.000Z',
  };

  it('aligns buckets to UTC boundaries across timezone/DST boundaries', () => {
    // 2026-03-08 07:00 UTC is after the US spring-forward; the UTC day
    // bucket is unaffected by local timezone shifts.
    expect(new Date(bucketStartUtc(Date.parse('2026-03-08T07:30:00Z'), '1d')).toISOString())
      .toBe('2026-03-08T00:00:00.000Z');
    expect(new Date(bucketStartUtc(Date.parse('2026-03-08T07:30:00Z'), '1h')).toISOString())
      .toBe('2026-03-08T07:00:00.000Z');
    // Weeks start Monday 00:00 UTC (2026-03-08 is a Sunday).
    expect(new Date(bucketStartUtc(Date.parse('2026-03-08T07:30:00Z'), '1w')).toISOString())
      .toBe('2026-03-02T00:00:00.000Z');
  });

  it('represents missing intervals as gaps and flags partial history', () => {
    const series = buildPriceSeries(
      [
        { timestamp: '2026-03-07T15:00:00Z', price: '0.31' },
        { timestamp: '2026-03-10T09:00:00Z', price: '0.35' },
        { timestamp: '2026-03-10T20:00:00Z', price: '0.36' }, // latest in bucket wins
        { timestamp: '2026-03-12T00:00:00Z', price: '9.99' }, // outside range
        { timestamp: '2026-03-09T00:00:00Z', price: 'not-a-price' },
      ],
      query,
      'horizon-trades',
    );
    expect(series.quoteCurrency).toBe('usd');
    expect(series.interval).toBe('1d');
    expect(series.source).toBe('horizon-trades');
    expect(series.points.map((p) => p.price)).toEqual(['0.31', null, null, '0.36']);
    expect(series.partialHistory).toBe(true);
    expect(series.gapCount).toBe(2);
  });

  it('bounds and paginates chart queries', () => {
    expect(() =>
      validatePriceHistoryQuery({ ...query, from: '2020-01-01T00:00:00Z', to: '2026-01-01T00:00:00Z' }),
    ).toThrow(RangeError);
    expect(() => validatePriceHistoryQuery({ ...query, pageSize: 201 })).toThrow(RangeError);
    expect(() => validatePriceHistoryQuery({ ...query, to: query.from })).toThrow(RangeError);

    const series = buildPriceSeries([], query, 'horizon-trades');
    const first = paginatePriceSeries(series, 3);
    expect(first.page).toHaveLength(3);
    expect(first.nextCursor).toBe(series.points[2].bucketStart);
    const second = paginatePriceSeries(series, 3, first.nextCursor ?? undefined);
    expect(second.page).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
  });
});

const swapRecord: HorizonOperationRecord = {
  id: '12345',
  type: 'path_payment_strict_send',
  transaction_hash: 'abc123def456',
  created_at: '2026-03-10T12:00:00Z',
  transaction_successful: true,
  from: ACCOUNT,
  to: ACCOUNT,
  source_amount: '100.0000000',
  source_asset_type: 'native',
  amount: '31.5000000',
  asset_type: 'credit_alphanum4',
  asset_code: 'USDC',
  asset_issuer: ISSUER,
};

describe('recent swap activity (#385)', () => {
  it('decodes a Horizon swap fixture with hash, ledger time, pair, amounts, finality', () => {
    const entry = decodeSwapOperation(swapRecord, ACCOUNT);
    expect(entry).toMatchObject({
      operationId: '12345',
      transactionHash: 'abc123def456',
      ledgerTime: '2026-03-10T12:00:00.000Z',
      pair: `XLM/USDC:${ISSUER}`,
      sent: { amount: '100.0000000', asset: 'XLM' },
      received: { amount: '31.5000000', asset: `USDC:${ISSUER}` },
      finality: 'confirmed',
    });
  });

  it('scopes entries to the account and rejects non-swap operations', () => {
    expect(decodeSwapOperation(swapRecord, 'GOTHERACCOUNT')).toBeNull();
    expect(decodeSwapOperation({ ...swapRecord, type: 'payment' }, ACCOUNT)).toBeNull();
    expect(
      decodeSwapOperation({ ...swapRecord, transaction_successful: false }, ACCOUNT)?.finality,
    ).toBe('failed');
    const pending = { ...swapRecord };
    delete pending.transaction_successful;
    expect(decodeSwapOperation(pending, ACCOUNT)?.finality).toBe('pending');
  });

  it('prevents duplicate ingestion and keeps loading failures explicit', async () => {
    const entry = decodeSwapOperation(swapRecord, ACCOUNT)!;
    expect(mergeSwapActivity([entry], [entry, entry])).toHaveLength(1);

    const ok = await loadSwapActivity(async () => [swapRecord, swapRecord], ACCOUNT);
    expect(ok.status).toBe('ok');
    if (ok.status === 'ok') expect(ok.entries).toHaveLength(1);

    const failed = await loadSwapActivity(async () => {
      throw new Error('Horizon unavailable');
    }, ACCOUNT);
    expect(failed).toEqual({ status: 'error', message: 'Horizon unavailable' });
  });
});

describe('swap receipts (#386)', () => {
  it('matches the confirmed operation exactly', () => {
    const entry = decodeSwapOperation(swapRecord, ACCOUNT)!;
    const receipt = buildSwapReceipt(entry, 'Stellar Public Network');
    expect(receipt).toMatchObject({
      network: 'Stellar Public Network',
      transactionHash: 'abc123def456',
      ledgerTime: '2026-03-10T12:00:00.000Z',
      sentAmount: '100.0000000',
      sentAsset: 'XLM',
      receivedAmount: '31.5000000',
      receivedAsset: `USDC:${ISSUER}`,
      status: 'completed',
    });
    const text = renderSwapReceiptText(receipt);
    expect(text).toContain('100.0000000 XLM');
    expect(text).toContain(`31.5000000 USDC:${ISSUER}`);
    expect(text).toContain('abc123def456');
    expect(swapReceiptFilename(receipt)).toBe('swap-receipt-abc123de.txt');
  });

  it('never presents pending or failed operations as completed', () => {
    const failed = decodeSwapOperation({ ...swapRecord, transaction_successful: false }, ACCOUNT)!;
    expect(() => buildSwapReceipt(failed, 'Stellar Public Network')).toThrow(/failed/);
    const pendingRecord = { ...swapRecord };
    delete pendingRecord.transaction_successful;
    const pending = decodeSwapOperation(pendingRecord, ACCOUNT)!;
    expect(() => buildSwapReceipt(pending, 'Stellar Public Network')).toThrow(/pending/);
  });
});

import {
  buildExecutionQualityReport,
  renderExecutionQualityText,
  stroopsToXlm,
  type QuoteSnapshot,
} from './executionQuality';

describe('post-trade execution quality (#387)', () => {
  const entry = decodeSwapOperation(swapRecord, ACCOUNT)!; // sent 100 XLM, received 31.5 USDC
  const quote: QuoteSnapshot = {
    quoteId: 'quote-1',
    quotedAt: '2026-03-10T11:59:00.000Z',
    source: 'horizon-paths',
    sent: { amount: '100.0000000', asset: 'XLM' },
    received: { amount: '31.0000000', asset: `USDC:${ISSUER}` },
    fee: { amount: '0.0001000', asset: 'XLM' },
  };

  it('reports favorable execution with exact differences and complete provenance', () => {
    const report = buildExecutionQualityReport(quote, { entry, feeChargedStroops: '100' });
    expect(report.provenance).toBe('complete');
    expect(report.outcome).toBe('favorable');
    expect(report.quote).toEqual({
      quoteId: 'quote-1',
      quotedAt: '2026-03-10T11:59:00.000Z',
      source: 'horizon-paths',
    });
    expect(report.ledger?.transactionHash).toBe('abc123def456');
    expect(report.sent?.difference).toBe('0');
    expect(report.received?.difference).toBe('0.5');
    expect(report.fee).toMatchObject({ quoted: '0.0001000', actual: '0.00001', difference: '-0.00009' });
    // 0.5 / 31 * 10_000 = 161.2903… bps
    expect(report.receivedDifferenceBps).toBe('161.29');
    expect(report.missing).toEqual([]);
    expect(renderExecutionQualityText(report)).toContain('Outcome: favorable');
  });

  it('reports adverse execution when less is received and more fee is charged', () => {
    const adverseQuote = {
      ...quote,
      received: { amount: '32.0000000', asset: `USDC:${ISSUER}` },
    };
    const report = buildExecutionQualityReport(adverseQuote, {
      entry,
      feeChargedStroops: '2000',
    });
    expect(report.provenance).toBe('complete');
    expect(report.outcome).toBe('adverse');
    expect(report.received?.difference).toBe('-0.5');
    expect(report.fee?.difference).toBe('0.0001');
    expect(report.receivedDifferenceBps).toBe('-156.25');
  });

  it('labels incomplete execution data as partial and names the gaps', () => {
    const noFeeQuote = { ...quote, fee: null };
    delete (noFeeQuote as Partial<QuoteSnapshot>).source;
    const report = buildExecutionQualityReport(noFeeQuote, { entry });
    expect(report.provenance).toBe('partial');
    expect(report.fee).toBeNull();
    expect(report.received?.difference).toBe('0.5');
    expect(report.missing).toContain('quoted fee not recorded in quote snapshot');
    expect(report.missing).toContain('quote source not recorded');
    expect(renderExecutionQualityText(report)).toContain('Provenance: partial');
  });

  it('is unavailable without a quote or a confirmed ledger operation', () => {
    expect(buildExecutionQualityReport(null, { entry }).provenance).toBe('unavailable');
    const pendingRecord = { ...swapRecord };
    delete pendingRecord.transaction_successful;
    const pending = decodeSwapOperation(pendingRecord, ACCOUNT)!;
    const report = buildExecutionQualityReport(quote, { entry: pending });
    expect(report.provenance).toBe('unavailable');
    expect(report.outcome).toBe('unknown');
    expect(report.ledger).toBeNull();
    expect(report.missing.join(' ')).toMatch(/not confirmed/);
  });

  it('refuses to compare mismatched assets and converts stroops exactly', () => {
    const mismatched = {
      ...quote,
      received: { amount: '31.0000000', asset: `EURC:${ISSUER}` },
    };
    const report = buildExecutionQualityReport(mismatched, {
      entry,
      feeChargedStroops: '100',
    });
    expect(report.received).toBeNull();
    expect(report.provenance).toBe('partial');
    expect(report.missing.join(' ')).toMatch(/asset mismatch/);
    expect(stroopsToXlm('10000000')).toBe('1');
    expect(stroopsToXlm('1')).toBe('0.0000001');
    expect(stroopsToXlm('not-a-number')).toBeNull();
  });
});
