/**
 * Post-trade execution quality reporting (#387).
 *
 * Compares the user-approved quote snapshot with the amounts and fee recorded
 * in the confirmed Stellar transaction. Differences use exact decimal
 * arithmetic (BigInt-scaled, never floating point), and any missing or
 * incomparable provenance is labelled explicitly instead of being estimated.
 */

import type { SwapActivityEntry, SwapAssetAmount } from './swapActivity';

/** The quote the user approved before submitting the swap. */
export interface QuoteSnapshot {
  /** Stable identifier of the quote the user approved. */
  quoteId: string;
  /** When the quote was issued (ISO-8601). */
  quotedAt: string;
  /** Where the quote came from, e.g. "horizon-paths". */
  source?: string;
  sent: SwapAssetAmount;
  received: SwapAssetAmount;
  /** Quoted network fee, when the quote included one. */
  fee?: SwapAssetAmount | null;
}

/** Authoritative values read back from the confirmed ledger transaction. */
export interface LedgerExecution {
  entry: SwapActivityEntry;
  /**
   * Fee actually charged, in stroops (1 XLM = 10,000,000 stroops), as
   * recorded on the transaction (Horizon `fee_charged`). Null/omitted when
   * the transaction record was not fetched.
   */
  feeChargedStroops?: string | null;
}

export type ExecutionProvenance = 'complete' | 'partial' | 'unavailable';
export type ExecutionOutcome = 'favorable' | 'adverse' | 'neutral' | 'mixed' | 'unknown';

export interface AmountDifference {
  asset: string;
  quoted: string;
  actual: string;
  /** actual − quoted, exact decimal string (sign included when non-zero). */
  difference: string;
}

export interface ExecutionQualityReport {
  provenance: ExecutionProvenance;
  outcome: ExecutionOutcome;
  /** Quote snapshot identification, when a quote was supplied. */
  quote: { quoteId: string; quotedAt: string; source: string | null } | null;
  /** Authoritative ledger identification, when the swap is confirmed. */
  ledger: { transactionHash: string; operationId: string; ledgerTime: string } | null;
  sent: AmountDifference | null;
  received: AmountDifference | null;
  fee: AmountDifference | null;
  /**
   * Received difference relative to the quoted received amount, in basis
   * points, exact to 2 decimal places. Null when not computable.
   */
  receivedDifferenceBps: string | null;
  /** Human-readable list of everything missing or incomparable. */
  missing: string[];
}

const DECIMAL_RE = /^-?\d+(\.\d+)?$/;

/** Parse a decimal string to a BigInt scaled by 10^scale. Null if invalid. */
function parseScaled(value: string, scale: number): bigint | null {
  if (!DECIMAL_RE.test(value.trim())) return null;
  const trimmed = value.trim();
  const negative = trimmed.startsWith('-');
  const [intPart, fracPart = ''] = trimmed.replace('-', '').split('.');
  if (fracPart.length > scale) return null;
  const scaled = BigInt(intPart + fracPart.padEnd(scale, '0'));
  return negative ? -scaled : scaled;
}

function scaleOf(...values: string[]): number {
  return Math.max(0, ...values.map((v) => (v.split('.')[1] ?? '').length));
}

/** Format a BigInt scaled by 10^scale as a decimal string, trimming zeros. */
function formatScaled(value: bigint, scale: number): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString().padStart(scale + 1, '0');
  const intPart = scale === 0 ? digits : digits.slice(0, -scale);
  const fracPart = scale === 0 ? '' : digits.slice(-scale).replace(/0+$/, '');
  const body = fracPart ? `${intPart}.${fracPart}` : intPart;
  return negative && value !== 0n ? `-${body}` : body;
}

/** Exact actual − quoted for one leg, or null when either amount is invalid. */
function difference(quoted: SwapAssetAmount, actual: SwapAssetAmount): AmountDifference | null {
  const scale = scaleOf(quoted.amount, actual.amount);
  const q = parseScaled(quoted.amount, scale);
  const a = parseScaled(actual.amount, scale);
  if (q === null || a === null) return null;
  return {
    asset: actual.asset,
    quoted: quoted.amount,
    actual: actual.amount,
    difference: formatScaled(a - q, scale),
  };
}

function signOf(diff: AmountDifference | null): number {
  if (!diff) return 0;
  if (diff.difference.startsWith('-')) return -1;
  return diff.difference === '0' ? 0 : 1;
}

/** Convert stroops to an exact XLM decimal string. Null when invalid. */
export function stroopsToXlm(stroops: string): string | null {
  if (!/^\d+$/.test(stroops.trim())) return null;
  return formatScaled(BigInt(stroops.trim()), 7);
}

function receivedBps(quoted: string, diff: AmountDifference): string | null {
  const scale = scaleOf(quoted, diff.difference);
  const q = parseScaled(quoted, scale);
  const d = parseScaled(diff.difference, scale);
  if (q === null || d === null || q <= 0n) return null;
  // bps = d / q * 10_000, exact to 2dp: compute d * 1_000_000 / q, rounded
  // half away from zero, then format with scale 2.
  const numerator = d * 1_000_000n;
  const quotient = numerator / q;
  const remainder = numerator % q;
  const rounded =
    (remainder < 0n ? -remainder : remainder) * 2n >= q
      ? quotient + (numerator < 0n ? -1n : 1n)
      : quotient;
  return formatScaled(rounded, 2);
}

/**
 * Build the execution quality report. Never fabricates: a missing quote, an
 * unconfirmed operation, an asset mismatch, or an unfetched fee yields
 * `partial`/`unavailable` provenance with the gaps named in `missing`.
 */
export function buildExecutionQualityReport(
  quote: QuoteSnapshot | null,
  ledger: LedgerExecution | null,
): ExecutionQualityReport {
  const missing: string[] = [];

  if (!quote) missing.push('approved quote snapshot unavailable');
  if (!ledger) missing.push('confirmed ledger transaction unavailable');
  if (ledger && ledger.entry.finality !== 'confirmed') {
    missing.push(`ledger operation is ${ledger.entry.finality}, not confirmed`);
  }

  const report: ExecutionQualityReport = {
    provenance: 'unavailable',
    outcome: 'unknown',
    quote: quote
      ? { quoteId: quote.quoteId, quotedAt: quote.quotedAt, source: quote.source ?? null }
      : null,
    ledger:
      ledger && ledger.entry.finality === 'confirmed'
        ? {
            transactionHash: ledger.entry.transactionHash,
            operationId: ledger.entry.operationId,
            ledgerTime: ledger.entry.ledgerTime,
          }
        : null,
    sent: null,
    received: null,
    fee: null,
    receivedDifferenceBps: null,
    missing,
  };
  if (quote && !quote.source) missing.push('quote source not recorded');
  if (!quote || !ledger || ledger.entry.finality !== 'confirmed') return report;

  const { entry } = ledger;
  for (const leg of ['sent', 'received'] as const) {
    if (quote[leg].asset !== entry[leg].asset) {
      missing.push(
        `${leg} asset mismatch: quoted ${quote[leg].asset}, ledger ${entry[leg].asset}`,
      );
    } else {
      report[leg] = difference(quote[leg], entry[leg]);
      if (!report[leg]) missing.push(`${leg} amount is not a valid decimal`);
    }
  }

  // Fee leg: quoted fee vs fee actually charged on-ledger.
  const actualFeeXlm =
    ledger.feeChargedStroops != null ? stroopsToXlm(ledger.feeChargedStroops) : null;
  if (!quote.fee) {
    missing.push('quoted fee not recorded in quote snapshot');
  } else if (ledger.feeChargedStroops == null) {
    missing.push('fee charged not fetched from ledger transaction');
  } else if (actualFeeXlm === null) {
    missing.push('fee charged is not a valid stroop amount');
  } else if (quote.fee.asset !== 'XLM') {
    missing.push(`quoted fee asset ${quote.fee.asset} is not the native fee asset XLM`);
  } else {
    report.fee = difference(quote.fee, { amount: actualFeeXlm, asset: 'XLM' });
    if (!report.fee) missing.push('quoted fee amount is not a valid decimal');
  }

  if (report.received) {
    report.receivedDifferenceBps = receivedBps(quote.received.amount, report.received);
  }

  // Outcome: receiving more / sending less / paying less fee is favorable.
  const favorable =
    signOf(report.received) > 0 || signOf(report.sent) < 0 || signOf(report.fee) < 0;
  const adverse =
    signOf(report.received) < 0 || signOf(report.sent) > 0 || signOf(report.fee) > 0;
  report.outcome =
    favorable && adverse ? 'mixed' : favorable ? 'favorable' : adverse ? 'adverse' : 'neutral';

  report.provenance =
    report.sent && report.received && report.fee && missing.length === 0
      ? 'complete'
      : report.sent || report.received || report.fee
        ? 'partial'
        : 'unavailable';
  if (report.provenance === 'unavailable') report.outcome = 'unknown';
  return report;
}

/** Plain-text rendering for receipts/downloads and support reports. */
export function renderExecutionQualityText(report: ExecutionQualityReport): string {
  const leg = (label: string, diff: AmountDifference | null) =>
    diff
      ? `${label}: quoted ${diff.quoted} ${diff.asset}, actual ${diff.actual} ${diff.asset}, difference ${diff.difference} ${diff.asset}`
      : `${label}: unavailable`;
  const lines = [
    'Post-trade execution quality',
    `Provenance: ${report.provenance}`,
    `Outcome: ${report.outcome}`,
    report.quote
      ? `Quote: ${report.quote.quoteId} at ${report.quote.quotedAt} (source: ${report.quote.source ?? 'not recorded'})`
      : 'Quote: unavailable',
    report.ledger
      ? `Ledger: ${report.ledger.transactionHash} at ${report.ledger.ledgerTime} (operation ${report.ledger.operationId})`
      : 'Ledger: unavailable',
    leg('Sent', report.sent),
    leg('Received', report.received),
    leg('Fee', report.fee),
  ];
  if (report.receivedDifferenceBps !== null) {
    lines.push(`Received difference: ${report.receivedDifferenceBps} bps vs quote`);
  }
  for (const item of report.missing) lines.push(`Missing: ${item}`);
  return lines.join('\n');
}
