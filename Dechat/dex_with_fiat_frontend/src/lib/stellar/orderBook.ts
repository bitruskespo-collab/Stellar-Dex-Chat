export interface OrderBookLevel {
  price: string;
  amount: string;
  timestamp: string | null;
}

export interface StellarOrderBook {
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
  fetchedAt: string;
  stale: boolean;
  complete: boolean;
}

interface HorizonOrderBookResponse {
  bids?: unknown;
  asks?: unknown;
  _links?: { next?: { href?: string } };
}

function normalizeLevel(value: unknown): OrderBookLevel | null {
  if (!value || typeof value !== 'object') return null;
  const level = value as Record<string, unknown>;
  if (typeof level.price !== 'string' || typeof level.amount !== 'string') return null;
  const timestamp =
    typeof level.last_modified_time === 'string' ? level.last_modified_time : null;
  return { price: level.price, amount: level.amount, timestamp };
}

export async function fetchStellarOrderBook(
  horizonUrl: string,
  params: URLSearchParams,
  options: { maxAgeMs?: number; signal?: AbortSignal } = {},
): Promise<StellarOrderBook> {
  const maxAgeMs = options.maxAgeMs ?? 30_000;
  const seen = new Set<string>();
  const bids: OrderBookLevel[] = [];
  const asks: OrderBookLevel[] = [];
  const separator = horizonUrl.includes('?') ? '&' : '?';
  let nextUrl: URL | null = new URL(`${horizonUrl}${separator}${params.toString()}`);
  let complete = true;

  while (nextUrl) {
    const key = nextUrl.toString();
    if (seen.has(key)) throw new Error('Paginated Horizon order book contains a cycle');
    seen.add(key);
    const response = await fetch(key, { signal: options.signal });
    if (!response.ok) throw new Error(`Horizon order-book request failed (${response.status})`);
    let payload: HorizonOrderBookResponse;
    try {
      payload = (await response.json()) as HorizonOrderBookResponse;
    } catch {
      throw new Error('Horizon order-book response was not valid JSON');
    }
    if (!Array.isArray(payload.bids) || !Array.isArray(payload.asks)) {
      throw new Error('Malformed Horizon order-book response');
    }
    bids.push(...payload.bids.map(normalizeLevel).filter((level): level is OrderBookLevel => level !== null));
    asks.push(...payload.asks.map(normalizeLevel).filter((level): level is OrderBookLevel => level !== null));

    const nextHref = payload._links?.next?.href;
    if (nextHref) {
      nextUrl = new URL(nextHref, horizonUrl);
    } else {
      nextUrl = null;
    }
  }

  const fetchedAt = new Date();
  const timestamps = [...bids, ...asks]
    .map((level) => (level.timestamp ? Date.parse(level.timestamp) : NaN))
    .filter((timestamp) => Number.isFinite(timestamp));
  const newestTimestamp = timestamps.length ? Math.max(...timestamps) : fetchedAt.getTime();
  const stale = fetchedAt.getTime() - newestTimestamp > maxAgeMs;
  if (seen.size > 1 && !complete) complete = false;
  return { bids, asks, fetchedAt: fetchedAt.toISOString(), stale, complete };
}
