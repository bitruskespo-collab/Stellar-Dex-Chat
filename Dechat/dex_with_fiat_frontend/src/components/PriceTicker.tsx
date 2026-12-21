'use client';

import { useState, useEffect, useRef, useCallback, useId } from 'react';
import { TrendingUp, TrendingDown } from 'lucide-react';
import { fetchTickerData, TickerData } from '@/lib/cryptoPriceService';

export type MarketDataFreshness = 'fresh' | 'stale' | 'unavailable';

interface PriceTickerProps {
  symbols?: string[];
  currency?: string;
  refreshInterval?: number;
  /** Age after which previously fetched values are considered stale. Defaults to 2x refreshInterval. */
  staleAfter?: number;
}

export default function PriceTicker({
  symbols = ['XLM', 'ETH', 'BTC'],
  currency = 'usd',
  refreshInterval = 60000, // 60 seconds default
  staleAfter,
}: PriceTickerProps) {
  const [prices, setPrices] = useState<TickerData>({});
  const [error, setError] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isStale, setIsStale] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [now, setNow] = useState<number>(() => Date.now());
  const refreshTimeoutRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const retryTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryCountRef = useRef(0);
  const hasPreviousDataRef = useRef(false);
  const fetchPricesRef = useRef<(() => Promise<void>) | null>(null);
  const isMounted = useRef(true);
  const requestSeqRef = useRef(0);
  const appliedSeqRef = useRef(0);
  const kbHelpId = useId();

  const staleThreshold = staleAfter ?? refreshInterval * 2;
=======

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  const itemsPerPage = 5;
  const totalPages = Math.max(1, Math.ceil(symbols.length / itemsPerPage));

  // Format price based on currency
  const formatPrice = (price: number) => {
    if (currency.toUpperCase() === 'JPY') {
      return `¥${price.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
    }
    if (currency.toUpperCase() === 'NGN') {
      return `₦${price.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
    }
    if (price < 1) {
      return `$${price.toFixed(4)}`;
    }
    if (price < 1000) {
      return `$${price.toFixed(2)}`;
    }
    return `$${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  // Format change percentage
  const formatChange = (change: number | undefined) => {
    if (change === undefined || change === null) return 'N/A%';
    const formatted = change.toFixed(2);
    return `${change >= 0 ? '+' : ''}${formatted}%`;
  };

  // Fetch prices with exponential backoff retry on failure
  const fetchPrices = useCallback(async () => {
    if (retryTimeoutRef.current) {
      clearTimeout(retryTimeoutRef.current);
      retryTimeoutRef.current = null;
    }

    const requestSeq = ++requestSeqRef.current;

    const scheduleRetry = () => {
      const delay = Math.min(1000 * Math.pow(2, retryCountRef.current), 30000);
      retryCountRef.current++;
      retryTimeoutRef.current = setTimeout(() => {
        if (isMounted.current && fetchPricesRef.current) void fetchPricesRef.current();
      }, delay);
    };

    try {
      if (isMounted.current) setError(false);
      const newPrices = await fetchTickerData(symbols, currency);
      if (!isMounted.current) return;
      // Ignore responses that arrive after a newer request has already been applied.
      if (requestSeq < appliedSeqRef.current) return;

      if (Object.keys(newPrices).length > 0) {
        appliedSeqRef.current = requestSeq;
        setPrices(newPrices);
        hasPreviousDataRef.current = true;
        setIsStale(false);
        setLastUpdatedAt(Date.now());
        setNow(Date.now());
        retryCountRef.current = 0;
      } else {
        setError(true);
        if (hasPreviousDataRef.current) setIsStale(true);
        scheduleRetry();
      }
    } catch (err) {
      console.error('Failed to fetch ticker data:', err);
      if (!isMounted.current) return;
      if (requestSeq < appliedSeqRef.current) return;
      setError(true);
      if (hasPreviousDataRef.current) setIsStale(true);
      scheduleRetry();
    } finally {
      if (isMounted.current) setIsLoading(false);
    }
  }, [symbols, currency]);

  // Keep ref in sync so retry timeouts always call the latest version
  useEffect(() => {
    fetchPricesRef.current = fetchPrices;
  }, [fetchPrices]);

  // Initial fetch and setup refresh interval
  useEffect(() => {
    void fetchPrices();

    refreshTimeoutRef.current = setInterval(() => {
      if (isMounted.current) {
        void fetchPrices();
      }
    }, refreshInterval);

    return () => {
      if (refreshTimeoutRef.current) clearInterval(refreshTimeoutRef.current);
      if (retryTimeoutRef.current) clearTimeout(retryTimeoutRef.current);
    };
  }, [fetchPrices, refreshInterval]);

  // Keep the displayed clock moving so freshness can be derived from the last update time.
  useEffect(() => {
    const tick = setInterval(() => {
      if (isMounted.current) setNow(Date.now());
    }, 1000);
    return () => clearInterval(tick);
  }, []);

  const hasData = Object.keys(prices).length > 0;
  const ageMs = lastUpdatedAt !== null ? Math.max(0, now - lastUpdatedAt) : null;
  const isExpired = ageMs !== null && ageMs > staleThreshold;
  const freshness: MarketDataFreshness = !hasData
    ? 'unavailable'
    : isStale || isExpired
      ? 'stale'
      : 'fresh';

  const formatAge = (ms: number) => {
    const seconds = Math.floor(ms / 1000);
    if (seconds < 60) return `${seconds}s ago`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    return `${hours}h ago`;
  };

  const formatTimestamp = (ts: number) =>
    new Date(ts).toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

  const [currentPage, setCurrentPage] = useState(0);

  const paginatedSymbols = symbols.slice(
    currentPage * itemsPerPage,
    (currentPage + 1) * itemsPerPage,
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCurrentPage((p) => Math.max(0, p - 1));
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCurrentPage((p) => Math.min(totalPages - 1, p + 1));
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        void fetchPrices();
      }
    },
    [fetchPrices, totalPages],
  );

  // Show error state
  if (isLoading && Object.keys(prices).length === 0) {
    return (
      <div className="theme-surface-muted rounded-lg border theme-border p-3 animate-pulse">
        <div className="space-y-2">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-8 theme-background rounded" />
          ))}
        </div>
      </div>
    );
  }

  if (error && Object.keys(prices).length === 0) {
    return (
      <div
        className="theme-surface-muted rounded-lg border theme-border p-3"
        data-testid="price-ticker"
        data-freshness="unavailable"
      >
        <div className="flex items-center justify-center gap-1.5 py-2">
          <span
            className="w-2 h-2 rounded-full bg-red-500"
            aria-hidden
          />
          <p className="theme-text-secondary text-sm text-center">
            Prices unavailable
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      role="region"
      tabIndex={0}
      aria-label="Market prices ticker"
      aria-keyshortcuts="ArrowLeft ArrowRight R"
      aria-describedby={kbHelpId}
      data-testid="price-ticker"
      data-freshness={freshness}
      onKeyDown={handleKeyDown}
      className="theme-surface-muted rounded-lg border theme-border p-3 outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)]"
    >
      <span id={kbHelpId} className="sr-only">
        Keyboard shortcuts: Left Arrow for previous page, Right Arrow for next
        page, R to refresh prices.
      </span>

      <div className="flex items-center justify-between mb-2">
        <h3 className="theme-text-primary text-xs font-semibold uppercase tracking-wider">
          Market Prices
        </h3>
        <div className="flex items-center gap-1.5">
          <span
            data-testid="freshness-indicator"
            className={`text-[10px] font-medium ${
              freshness === 'fresh'
                ? 'text-green-500 dark:text-green-400'
                : freshness === 'stale'
                  ? 'text-yellow-500 dark:text-yellow-400'
                  : 'text-red-500 dark:text-red-400'
            }`}
          >
            {freshness === 'fresh'
              ? 'Fresh'
              : freshness === 'stale'
                ? 'Stale'
                : 'Unavailable'}
          </span>
          <div
            className={`w-2 h-2 rounded-full transition-colors duration-300 ${
              freshness === 'fresh'
                ? 'bg-green-500'
                : freshness === 'stale'
                  ? 'bg-yellow-400'
                  : 'bg-red-500'
            }`}
            aria-label={
              freshness === 'fresh'
                ? 'Live'
                : freshness === 'stale'
                  ? 'Stale data — reconnecting'
                  : 'Data unavailable'
            }
          />
        </div>
      </div>

      {lastUpdatedAt !== null && (
        <p
          data-testid="last-updated"
          className="theme-text-secondary text-[10px] mb-2"
        >
          Updated {formatTimestamp(lastUpdatedAt)}
          {ageMs !== null ? ` (${formatAge(ageMs)})` : ''}
        </p>
      )}

      <div className="space-y-2">
        {paginatedSymbols.map((symbol) => {
          const priceData = prices[symbol];

          if (!priceData) {
            return (
              <div
                key={symbol}
                className="flex items-center justify-between text-xs h-6 opacity-50"
              >
                <span className="theme-text-secondary font-medium">
                  {symbol}
                </span>
                <span className="theme-text-secondary">--</span>
              </div>
            );
          }

          const change = priceData.change24h;
          const isPositive = change !== undefined && change >= 0;
          const isNegative = change !== undefined && change < 0;

          return (
            <div
              key={symbol}
              className="flex items-center justify-between text-xs transition-all duration-300 group"
            >
              <div className="flex items-center gap-1.5 flex-1 min-w-0">
                <span className="theme-text-primary font-semibold whitespace-nowrap">
                  {symbol}
                </span>
                <span className="theme-text-secondary truncate">
                  {formatPrice(priceData.price)}
                </span>
              </div>

              <div
                className={`flex items-center gap-0.5 whitespace-nowrap ml-2 transition-colors duration-300 ${
                  isPositive
                    ? 'text-green-500 dark:text-green-400'
                    : isNegative
                      ? 'text-red-500 dark:text-red-400'
                      : 'theme-text-secondary'
                }`}
              >
                {isPositive && <TrendingUp className="w-3 h-3" aria-hidden />}
                {isNegative && <TrendingDown className="w-3 h-3" aria-hidden />}
                <span className="font-medium">{formatChange(change)}</span>
              </div>
            </div>
          );
        })}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 mt-3 pt-2 border-t border-gray-100 dark:border-gray-800">
          <button
            type="button"
            onClick={() => setCurrentPage((p) => Math.max(0, p - 1))}
            disabled={currentPage === 0}
            aria-label="Previous price page"
            className="p-1 hover:bg-gray-100 dark:hover:bg-gray-800 rounded disabled:opacity-30"
          >
            <svg
              className="w-3 h-3"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              aria-hidden
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M15 19l-7-7 7-7"
              />
            </svg>
          </button>
          <span
            className="text-[10px] theme-text-secondary font-medium"
            aria-live="polite"
          >
            {currentPage + 1} / {totalPages}
          </span>
          <button
            type="button"
            onClick={() =>
              setCurrentPage((p) => Math.min(totalPages - 1, p + 1))
            }
            disabled={currentPage === totalPages - 1}
            aria-label="Next price page"
            className="p-1 hover:bg-gray-100 dark:hover:bg-gray-800 rounded disabled:opacity-30"
          >
            <svg
              className="w-3 h-3"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              aria-hidden
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9 5l7 7-7 7"
              />
            </svg>
          </button>
        </div>
      )}

      {freshness === 'stale' && (
        <p
          data-testid="stale-notice"
          className="text-yellow-500 dark:text-yellow-400 text-[10px] mt-2 text-center"
          aria-live="polite"
        >
          Prices may be stale — retrying&hellip;
        </p>
      )}
      {freshness === 'fresh' && (
        <p className="theme-text-secondary text-[10px] mt-2 text-center opacity-60">
          Focus this panel and press R to refresh
        </p>
      )}
    </div>
  );
}
