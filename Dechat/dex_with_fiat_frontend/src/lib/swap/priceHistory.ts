/**
 * Historical price series for supported assets (#384).
 *
 * Queries are explicitly time-bounded and paginated. Buckets are aligned to
 * UTC boundaries so a series is identical regardless of the viewer's local
 * timezone (including DST transitions). Intervals with no sourced data are
 * emitted as gaps (`price: null`) — values are never interpolated or
 * fabricated. Every series carries its quote currency, interval, and data
 * source so the chart can label them.
 */

export type PriceInterval = '1h' | '1d' | '1w';

export const INTERVAL_MS: Record<PriceInterval, number> = {
  '1h': 60 * 60 * 1000,
  '1d': 24 * 60 * 60 * 1000,
  '1w': 7 * 24 * 60 * 60 * 1000,
};

/** Hard bounds so a chart query can never request an unbounded range. */
export const MAX_SERIES_POINTS = 500;
export const MAX_PAGE_SIZE = 200;

export interface PricePointInput {
  /** ISO-8601 timestamp of the sourced observation. */
  timestamp: string;
  /** Decimal price as a string, exactly as sourced (no float rounding). */
  price: string;
}

export interface PriceHistoryQuery {
  asset: string;
  quoteCurrency: string;
  interval: PriceInterval;
  /** Inclusive range start, ISO-8601. */
  from: string;
  /** Exclusive range end, ISO-8601. */
  to: string;
  pageSize?: number;
  /** Bucket-start ISO timestamp to resume after (exclusive). */
  cursor?: string;
}

export interface PriceSeriesPoint {
  /** UTC bucket start, ISO-8601. */
  bucketStart: string;
  /** Sourced price for the bucket, or null for a gap. Never fabricated. */
  price: string | null;
}

export interface PriceSeries {
  asset: string;
  quoteCurrency: string;
  interval: PriceInterval;
  /** Named data source the points came from (e.g. "horizon-trades"). */
  source: string;
  points: PriceSeriesPoint[];
  /** True when sourced history does not cover the whole requested range. */
  partialHistory: boolean;
  gapCount: number;
}

const DECIMAL_RE = /^(0|[1-9]\d*)(\.\d+)?$/;

export function validatePriceHistoryQuery(query: PriceHistoryQuery): Required<Omit<PriceHistoryQuery, 'cursor'>> & { cursor?: string } {
  const fromMs = Date.parse(query.from);
  const toMs = Date.parse(query.to);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) {
    throw new RangeError('Price history range must use ISO-8601 timestamps.');
  }
  if (fromMs >= toMs) {
    throw new RangeError('Price history range start must be before its end.');
  }
  const buckets = Math.ceil((toMs - fromMs) / INTERVAL_MS[query.interval]);
  if (buckets > MAX_SERIES_POINTS) {
    throw new RangeError(
      `Price history range spans ${buckets} ${query.interval} buckets; the maximum is ${MAX_SERIES_POINTS}. Narrow the range or use a larger interval.`,
    );
  }
  const pageSize = query.pageSize ?? MAX_PAGE_SIZE;
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
    throw new RangeError(`pageSize must be an integer between 1 and ${MAX_PAGE_SIZE}.`);
  }
  if (!query.asset.trim() || !query.quoteCurrency.trim()) {
    throw new RangeError('Price history query requires an asset and a quote currency.');
  }
  return { ...query, pageSize };
}

/** Start of the UTC bucket containing `ms`. Weeks start Monday 00:00 UTC. */
export function bucketStartUtc(ms: number, interval: PriceInterval): number {
  const d = new Date(ms);
  if (interval === '1h') {
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours());
  }
  const dayStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  if (interval === '1d') return dayStart;
  const mondayOffset = (d.getUTCDay() + 6) % 7; // Mon=0 … Sun=6
  return dayStart - mondayOffset * INTERVAL_MS['1d'];
}

/**
 * Build a gap-preserving series from sourced points. When several points fall
 * in one bucket the latest observation wins. Points outside [from, to) and
 * malformed prices are ignored rather than repaired.
 */
export function buildPriceSeries(
  inputs: PricePointInput[],
  query: PriceHistoryQuery,
  source: string,
): PriceSeries {
  const q = validatePriceHistoryQuery(query);
  const fromMs = Date.parse(q.from);
  const toMs = Date.parse(q.to);
  const step = INTERVAL_MS[q.interval];

  const byBucket = new Map<number, { at: number; price: string }>();
  for (const input of inputs) {
    const at = Date.parse(input.timestamp);
    if (!Number.isFinite(at) || at < fromMs || at >= toMs) continue;
    if (!DECIMAL_RE.test(input.price) || Number(input.price) <= 0) continue;
    const bucket = bucketStartUtc(at, q.interval);
    const existing = byBucket.get(bucket);
    if (!existing || at >= existing.at) byBucket.set(bucket, { at, price: input.price });
  }

  const points: PriceSeriesPoint[] = [];
  let gapCount = 0;
  for (let bucket = bucketStartUtc(fromMs, q.interval); bucket < toMs; bucket += step) {
    const hit = byBucket.get(bucket);
    if (!hit) gapCount += 1;
    points.push({ bucketStart: new Date(bucket).toISOString(), price: hit ? hit.price : null });
  }

  return {
    asset: q.asset,
    quoteCurrency: q.quoteCurrency,
    interval: q.interval,
    source,
    points,
    partialHistory: gapCount > 0,
    gapCount,
  };
}

/** Cursor-paginate a built series; `nextCursor` is null on the last page. */
export function paginatePriceSeries(
  series: PriceSeries,
  pageSize: number,
  cursor?: string,
): { page: PriceSeriesPoint[]; nextCursor: string | null } {
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
    throw new RangeError(`pageSize must be an integer between 1 and ${MAX_PAGE_SIZE}.`);
  }
  const remaining = cursor
    ? series.points.filter((p) => p.bucketStart > cursor)
    : series.points;
  const page = remaining.slice(0, pageSize);
  const nextCursor =
    remaining.length > pageSize && page.length > 0 ? page[page.length - 1].bucketStart : null;
  return { page, nextCursor };
}
