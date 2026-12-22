/**
 * Bounded issuer metadata cache with single-flight refresh and deterministic
 * invalidation.
 *
 * Asset metadata (trust labels, issuer info, etc.) is cached per asset key.
 * Every entry records where the value came from, when it was fetched, when it
 * expires, the value itself, and whether it is stale (i.e. a refresh failed
 * and we are serving the last-known value).
 *
 * Design goals:
 *  - Bounded: at most `maxEntries` entries are retained (LRU eviction).
 *  - Bounded staleness: entries expire after `ttlMs`; a refresh is attempted
 *    when an entry is expired or missing.
 *  - Single-flight: concurrent refreshes for the same key share one in-flight
 *    promise, so the loader is invoked at most once per key at a time.
 *  - Failure handling: if a refresh fails, the last-known value is preserved
 *    and marked `stale: true` rather than being dropped.
 *  - Deterministic invalidation: invalidate by asset, issuer, or network.
 *  - Testable: the clock is injectable via `now`.
 */

export type IssuerMetadataSource = string;

export interface IssuerMetadataEntry<T = unknown> {
  /** Asset key this entry belongs to. */
  asset: string;
  /** Issuer identifier associated with the asset (used for invalidation). */
  issuer?: string;
  /** Network identifier associated with the asset (used for invalidation). */
  network?: string;
  /** Where the value came from (e.g. "issuer-api", "cache", "fallback"). */
  source: IssuerMetadataSource;
  /** Timestamp (ms since epoch) when the value was fetched. */
  fetchedAt: number;
  /** Timestamp (ms since epoch) when the value expires. */
  expiresAt: number;
  /** The cached metadata value. */
  value: T;
  /** True when the value is last-known and a refresh attempt failed. */
  stale: boolean;
}

export interface IssuerMetadataRefreshPolicy {
  /** Time-to-live for a cached entry, in milliseconds. */
  ttlMs: number;
  /** Maximum number of entries retained in the cache. */
  maxEntries: number;
}

export const DEFAULT_REFRESH_POLICY: IssuerMetadataRefreshPolicy = {
  ttlMs: 5 * 60 * 1000,
  maxEntries: 500,
};

export interface IssuerMetadataLoaderResult<T = unknown> {
  value: T;
  source?: IssuerMetadataSource;
  issuer?: string;
  network?: string;
}

export type IssuerMetadataLoader<T = unknown> = (
  asset: string,
) => Promise<IssuerMetadataLoaderResult<T>>;

export interface IssuerMetadataCacheOptions<T = unknown> {
  /** Loader used to fetch fresh metadata for an asset. */
  loader: IssuerMetadataLoader<T>;
  /** Refresh policy (TTL and max entries). */
  policy?: Partial<IssuerMetadataRefreshPolicy>;
  /** Injectable clock returning ms since epoch. Defaults to Date.now. */
  now?: () => number;
}

export interface GetMetadataOptions {
  /**
   * When true, a fresh (non-expired) entry is returned without contacting the
   * loader. Defaults to true.
   */
  allowFresh?: boolean;
}

export interface GetMetadataResult<T = unknown> {
  entry: IssuerMetadataEntry<T>;
  /** True when the returned entry was served from cache without a refresh. */
  fromCache: boolean;
}

export class IssuerMetadataCache<T = unknown> {
  private readonly loader: IssuerMetadataLoader<T>;
  private readonly policy: IssuerMetadataRefreshPolicy;
  private readonly now: () => number;

  /** Insertion-ordered map used for LRU eviction. */
  private readonly entries = new Map<string, IssuerMetadataEntry<T>>();

  /** In-flight refresh promises keyed by asset. */
  private readonly inFlight = new Map<string, Promise<IssuerMetadataEntry<T>>>();

  constructor(options: IssuerMetadataCacheOptions<T>) {
    this.loader = options.loader;
    this.policy = {
      ttlMs: options.policy?.ttlMs ?? DEFAULT_REFRESH_POLICY.ttlMs,
      maxEntries: options.policy?.maxEntries ?? DEFAULT_REFRESH_POLICY.maxEntries,
    };
    this.now = options.now ?? (() => Date.now());
  }

  /** Current refresh policy. */
  getPolicy(): IssuerMetadataRefreshPolicy {
    return { ...this.policy };
  }

  /** Number of entries currently held. */
  size(): number {
    return this.entries.size;
  }

  /**
   * Returns metadata for an asset, refreshing it when missing or expired.
   *
   * - Fresh entries are returned directly.
   * - Expired or missing entries trigger a single-flight refresh.
   * - If the refresh fails and a last-known value exists, that value is
   *   returned with `stale: true`.
   * - If the refresh fails and no value exists, the error is rethrown.
   */
  async get(
    asset: string,
    options: GetMetadataOptions = {},
  ): Promise<GetMetadataResult<T>> {
    const allowFresh = options.allowFresh ?? true;
    const existing = this.entries.get(asset);

    if (existing && allowFresh && !this.isExpired(existing)) {
      // Refresh LRU position.
      this.entries.delete(asset);
      this.entries.set(asset, existing);
      return { entry: existing, fromCache: true };
    }

    const entry = await this.refresh(asset);
    return { entry, fromCache: false };
  }

  /**
   * Synchronously returns the cached entry (if any) without triggering a
   * refresh. Useful for rendering last-known values immediately.
   */
  peek(asset: string): IssuerMetadataEntry<T> | undefined {
    const entry = this.entries.get(asset);
    if (!entry) return undefined;
    return { ...entry };
  }

  /**
   * Refreshes an asset's metadata. Concurrent calls for the same asset share
   * a single in-flight loader invocation.
   */
  refresh(asset: string): Promise<IssuerMetadataEntry<T>> {
    const pending = this.inFlight.get(asset);
    if (pending) return pending;

    const promise = this.doRefresh(asset).finally(() => {
      this.inFlight.delete(asset);
    });
    this.inFlight.set(asset, promise);
    return promise;
  }

  private async doRefresh(asset: string): Promise<IssuerMetadataEntry<T>> {
    const previous = this.entries.get(asset);
    try {
      const result = await this.loader(asset);
      const fetchedAt = this.now();
      const entry: IssuerMetadataEntry<T> = {
        asset,
        issuer: result.issuer ?? previous?.issuer,
        network: result.network ?? previous?.network,
        source: result.source ?? 'loader',
        fetchedAt,
        expiresAt: fetchedAt + this.policy.ttlMs,
        value: result.value,
        stale: false,
      };
      this.store(entry);
      return { ...entry };
    } catch (error) {
      if (previous) {
        // Preserve the last-known value, marked stale. Keep the original
        // expiry so the next read will attempt another refresh.
        const staleEntry: IssuerMetadataEntry<T> = {
          ...previous,
          stale: true,
        };
        this.store(staleEntry);
        return { ...staleEntry };
      }
      throw error;
    }
  }

  private store(entry: IssuerMetadataEntry<T>): void {
    this.entries.delete(entry.asset);
    this.entries.set(entry.asset, entry);
    this.evictIfNeeded();
  }

  private evictIfNeeded(): void {
    const max = Math.max(1, this.policy.maxEntries);
    while (this.entries.size > max) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      this.entries.delete(oldestKey);
    }
  }

  private isExpired(entry: IssuerMetadataEntry<T>): boolean {
    return this.now() >= entry.expiresAt;
  }

  /**
   * Deterministically invalidates a single asset. Returns true if an entry
   * was removed.
   */
  invalidateAsset(asset: string): boolean {
    return this.entries.delete(asset);
  }

  /**
   * Deterministically invalidates all entries belonging to an issuer.
   * Returns the number of entries removed.
   */
  invalidateIssuer(issuer: string): number {
    return this.invalidateWhere((entry) => entry.issuer === issuer);
  }

  /**
   * Deterministically invalidates all entries belonging to a network.
   * Returns the number of entries removed.
   */
  invalidateNetwork(network: string): number {
    return this.invalidateWhere((entry) => entry.network === network);
  }

  /** Removes all entries. Returns the number removed. */
  clear(): number {
    const count = this.entries.size;
    this.entries.clear();
    return count;
  }

  private invalidateWhere(
    predicate: (entry: IssuerMetadataEntry<T>) => boolean,
  ): number {
    let removed = 0;
    for (const [key, entry] of this.entries) {
      if (predicate(entry)) {
        this.entries.delete(key);
        removed += 1;
      }
    }
    return removed;
  }
}

/** Convenience factory. */
export function createIssuerMetadataCache<T = unknown>(
  options: IssuerMetadataCacheOptions<T>,
): IssuerMetadataCache<T> {
  return new IssuerMetadataCache<T>(options);
}