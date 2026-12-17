/**
 * Stable-cursor pagination helpers for the payout API client (#469).
 *
 * Filters and cursor tokens are passed through untouched, iteration stops at
 * documented bounds, and records are never silently repeated — even when new
 * records are inserted between pages, duplicates by id are dropped and a
 * cursor that fails to advance terminates iteration instead of looping.
 */

export interface CursorPage<T> {
  items: T[];
  /** Opaque token for the next page, or null when exhausted. */
  nextCursor: string | null;
}

export interface CursorRequest<F> {
  cursor: string | null;
  limit: number;
  filters: F;
}

export interface PaginateOptions<F> {
  filters: F;
  /** Page size, bounded to [1, 100]. */
  limit?: number;
  /** Hard stop on pages fetched, bounded to [1, 1000]. */
  maxPages?: number;
  /** Hard stop on records returned, bounded to [1, 100000]. */
  maxItems?: number;
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.floor(value)));

export async function* paginateCursor<T extends { id: string }, F>(
  fetchPage: (request: CursorRequest<F>) => Promise<CursorPage<T>>,
  options: PaginateOptions<F>,
): AsyncGenerator<T, void, undefined> {
  const limit = clamp(options.limit ?? 50, 1, 100);
  const maxPages = clamp(options.maxPages ?? 100, 1, 1000);
  const maxItems = clamp(options.maxItems ?? 10_000, 1, 100_000);
  const seenIds = new Set<string>();
  const seenCursors = new Set<string>();
  let cursor: string | null = null;
  let yielded = 0;

  for (let page = 0; page < maxPages; page += 1) {
    const result = await fetchPage({ cursor, limit, filters: options.filters });
    for (const item of result.items) {
      if (yielded >= maxItems) return;
      if (seenIds.has(item.id)) continue; // insertion shifted a record back in
      seenIds.add(item.id);
      yielded += 1;
      yield item;
    }
    const next = result.nextCursor;
    if (!next) return;
    if (next === cursor || seenCursors.has(next)) return; // cursor not advancing
    seenCursors.add(next);
    cursor = next;
  }
}

export async function collectCursorPages<T extends { id: string }, F>(
  fetchPage: (request: CursorRequest<F>) => Promise<CursorPage<T>>,
  options: PaginateOptions<F>,
): Promise<T[]> {
  const items: T[] = [];
  for await (const item of paginateCursor(fetchPage, options)) items.push(item);
  return items;
}
