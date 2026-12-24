import type { StellarAsset } from '@/lib/sdex';

export const ASSET_WATCHLIST_STORAGE_KEY = 'stellar_asset_watchlist';
export const ASSET_WATCHLIST_VERSION = 1;
export const MAX_PINNED_ASSETS = 100;

export type WatchableAsset = Pick<StellarAsset, 'type' | 'code' | 'issuer'>;

export interface AssetWatchlistRecord {
  version: typeof ASSET_WATCHLIST_VERSION;
  assets: WatchableAsset[];
}

export interface DecodedAssetWatchlist {
  assets: WatchableAsset[];
  migrated: boolean;
  corrupted: boolean;
}

export function getAssetWatchlistId(asset: WatchableAsset): string {
  return asset.type === 'native' ? 'native' : `${asset.code}:${asset.issuer}`;
}

function isWatchableAsset(value: unknown): value is WatchableAsset {
  if (!value || typeof value !== 'object') return false;
  const asset = value as Record<string, unknown>;
  if (asset.type === 'native') {
    return asset.code === 'XLM' && asset.issuer === null;
  }
  return (
    (asset.type === 'credit_alphanum4' || asset.type === 'credit_alphanum12') &&
    typeof asset.code === 'string' &&
    /^[A-Za-z0-9]{1,12}$/.test(asset.code) &&
    (asset.type !== 'credit_alphanum4' || asset.code.length <= 4) &&
    (asset.type !== 'credit_alphanum12' || asset.code.length >= 5) &&
    typeof asset.issuer === 'string' &&
    /^G[A-Z2-7]{55}$/.test(asset.issuer)
  );
}

function normalizeAssets(value: unknown): WatchableAsset[] {
  if (!Array.isArray(value)) return [];
  const assets: WatchableAsset[] = [];
  const seen = new Set<string>();

  for (const candidate of value) {
    const rawAsset =
      candidate && typeof candidate === 'object' && 'asset' in candidate
        ? (candidate as { asset: unknown }).asset
        : candidate;
    if (!isWatchableAsset(rawAsset)) continue;
    const asset: WatchableAsset = {
      type: rawAsset.type,
      code: rawAsset.code,
      issuer: rawAsset.issuer,
    };
    const id = getAssetWatchlistId(asset);
    if (seen.has(id)) continue;
    seen.add(id);
    assets.push(asset);
    if (assets.length === MAX_PINNED_ASSETS) break;
  }

  return assets;
}

export function decodeAssetWatchlist(
  raw: string | null,
): DecodedAssetWatchlist {
  if (raw === null) return { assets: [], migrated: false, corrupted: false };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { assets: [], migrated: true, corrupted: true };
  }

  if (Array.isArray(parsed)) {
    const assets = normalizeAssets(parsed);
    return {
      assets,
      migrated: true,
      corrupted: assets.length !== parsed.length,
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { assets: [], migrated: true, corrupted: true };
  }

  const record = parsed as { version?: unknown; assets?: unknown };
  if (record.version === ASSET_WATCHLIST_VERSION) {
    if (!Array.isArray(record.assets)) {
      return { assets: [], migrated: true, corrupted: true };
    }
    const assets = normalizeAssets(record.assets);
    return {
      assets,
      migrated: JSON.stringify(record.assets) !== JSON.stringify(assets),
      corrupted: assets.length !== record.assets.length,
    };
  }

  if (record.version === 0 && Array.isArray(record.assets)) {
    const assets = normalizeAssets(record.assets);
    return {
      assets,
      migrated: true,
      corrupted: assets.length !== record.assets.length,
    };
  }

  return { assets: [], migrated: true, corrupted: true };
}

export function encodeAssetWatchlist(assets: WatchableAsset[]): string {
  const record: AssetWatchlistRecord = {
    version: ASSET_WATCHLIST_VERSION,
    assets: normalizeAssets(assets),
  };
  return JSON.stringify(record);
}
