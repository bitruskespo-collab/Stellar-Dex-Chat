'use client';

/**
 * Asset detail panel (#384–#387): bounded historical price chart with
 * explicit quote currency / interval / source and visible gaps, recent
 * account-scoped swap activity with explicit loading and failure states, and
 * a downloadable receipt for confirmed swaps only.
 */

import { useEffect, useState } from 'react';
import type { PriceSeries } from '@/lib/swap/priceHistory';
import type { SwapActivityEntry } from '@/lib/swap/swapActivity';
import { buildSwapReceipt, downloadSwapReceipt } from '@/lib/swap/swapReceipt';
import type { ExecutionQualityReport } from '@/lib/swap/executionQuality';
import {
  getIssuerMetadata,
  invalidateIssuerMetadata,
  type IssuerMetadataEntry,
} from '@/lib/assets/issuerMetadataCache';

export type SwapActivityState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ok'; entries: SwapActivityEntry[] };

interface AssetDetailPanelProps {
  series: PriceSeries;
  activity: SwapActivityState;
  /** Network label receipts are issued for, e.g. "Stellar Public Network". */
  network: string;
  /** Post-trade execution quality reports (#387), keyed by operation id. */
  executionReports?: Record<string, ExecutionQualityReport>;
  /** Issuer of the asset being viewed; drives the trust label and cache key. */
  issuer?: string;
  /** Network the asset lives on; part of the deterministic cache key. */
  networkKey?: string;
}

const CHART_WIDTH = 640;
const CHART_HEIGHT = 180;

/** Polyline segments split at gaps so missing intervals stay visibly missing. */
function chartSegments(series: PriceSeries): string[] {
  const values = series.points
    .map((p) => (p.price === null ? null : Number(p.price)))
    .filter((v): v is number => v !== null && Number.isFinite(v));
  if (values.length === 0 || series.points.length < 2) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const segments: string[] = [];
  let current: string[] = [];
  series.points.forEach((point, index) => {
    if (point.price === null) {
      if (current.length > 1) segments.push(current.join(' '));
      current = [];
      return;
    }
    const x = (index / (series.points.length - 1)) * CHART_WIDTH;
    const y = CHART_HEIGHT - ((Number(point.price) - min) / span) * (CHART_HEIGHT - 16) - 8;
    current.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  });
  if (current.length > 1) segments.push(current.join(' '));
  return segments;
}

export default function AssetDetailPanel({
  series,
  activity,
  network,
  executionReports,
  issuer,
  networkKey,
}: AssetDetailPanelProps) {
  const segments = chartSegments(series);
  const [issuerMetadata, setIssuerMetadata] = useState<IssuerMetadataEntry | null>(null);

  // Deterministic invalidation: whenever the issuer or network changes, drop
  // the cached entry for the previous key so no stale trust label survives.
  useEffect(() => {
    if (!issuer) {
      setIssuerMetadata(null);
      return;
    }
    let cancelled = false;
    const key = { issuer, network: networkKey ?? network };
    setIssuerMetadata(null);
    getIssuerMetadata(key)
      .then((entry) => {
        if (!cancelled) setIssuerMetadata(entry);
      })
      .catch(() => {
        if (!cancelled) setIssuerMetadata(null);
      });
    return () => {
      cancelled = true;
      invalidateIssuerMetadata(key);
    };
  }, [issuer, networkKey, network]);

  return (
    <section aria-label={`${series.asset} detail`} className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">
          {series.asset} / {series.quoteCurrency.toUpperCase()}
        </h2>
        <p className="text-sm text-gray-500">
          {series.interval} intervals · source: {series.source}
          {series.partialHistory
            ? ` · partial history (${series.gapCount} missing interval${series.gapCount === 1 ? '' : 's'} shown as gaps)`
            : ''}
        </p>
        {issuerMetadata && (
          <p className="text-sm text-gray-500" data-testid="issuer-metadata">
            issuer: {issuerMetadata.source}
            {issuerMetadata.stale ? ' · stale (refresh failed, showing last-known value)' : ''}
            {issuerMetadata.expiresAt
              ? ` · expires ${new Date(issuerMetadata.expiresAt).toISOString()}`
              : ''}
          </p>
        )}
        {segments.length > 0 ? (
          <svg
            viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
            role="img"
            aria-label={`Historical ${series.asset} price in ${series.quoteCurrency.toUpperCase()}, ${series.interval} intervals`}
            className="mt-2 w-full"
          >
            {segments.map((points, i) => (
              <polyline key={i} points={points} fill="none" stroke="currentColor" strokeWidth="2" />
            ))}
          </svg>
        ) : (
          <p className="mt-2 text-sm text-gray-500">No sourced price history in this range.</p>
        )}
      </div>

      <div>
        <h3 className="text-base font-semibold">Recent swap activity</h3>
        {activity.status === 'loading' && <p className="text-sm text-gray-500">Loading swap activity…</p>}
        {activity.status === 'error' && (
          <p role="alert" className="text-sm text-red-600">
            Swap activity could not be loaded: {activity.message}
          </p>
        )}
        {activity.status === 'ok' && activity.entries.length === 0 && (
          <p className="text-sm text-gray-500">No recent swaps for this account.</p>
        )}
        {activity.status === 'ok' && activity.entries.length > 0 && (
          <ul className="divide-y">
            {activity.entries.map((entry) => (
              <li key={entry.operationId} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <span className="font-medium">{entry.pair}</span>
                <span>
                  {entry.sent.amount} {entry.sent.asset} → {entry.received.amount} {entry.received.asset}
                </span>
                <span className="text-gray-500">{entry.ledgerTime}</span>
                <span className="font-mono text-xs text-gray-500">{entry.transactionHash}</span>
                <span>{entry.finality}</span>
                {executionReports?.[entry.operationId] && (
                  <span className="text-gray-500">
                    execution: {executionReports[entry.operationId].outcome} (
                    {executionReports[entry.operationId].provenance}
                    {executionReports[entry.operationId].receivedDifferenceBps !== null
                      ? `, ${executionReports[entry.operationId].receivedDifferenceBps} bps vs quote`
                      : ''}
                    )
                  </span>
                )}
                {entry.finality === 'confirmed' && (
                  <button
                    type="button"
                    className="underline"
                    onClick={() => downloadSwapReceipt(buildSwapReceipt(entry, network))}
                  >
                    Download receipt
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
