'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ASSET_WATCHLIST_STORAGE_KEY,
  decodeAssetWatchlist,
  encodeAssetWatchlist,
  getAssetWatchlistId,
  MAX_PINNED_ASSETS,
  type WatchableAsset,
} from '@/lib/assetWatchlist';

type AddAssetResult =
  'added' | 'already-pinned' | 'limit-reached' | 'storage-error';

export function useAssetWatchlist() {
  const [assets, setAssets] = useState<WatchableAsset[]>([]);
  const assetsRef = useRef<WatchableAsset[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);

  useEffect(() => {
    try {
      const decoded = decodeAssetWatchlist(
        window.localStorage.getItem(ASSET_WATCHLIST_STORAGE_KEY),
      );
      assetsRef.current = decoded.assets;
      setAssets(decoded.assets);
      if (decoded.corrupted) {
        setRecoveryNotice(
          'Invalid or excess saved pins were removed while recovering the watchlist.',
        );
      }
      if (decoded.migrated) {
        window.localStorage.setItem(
          ASSET_WATCHLIST_STORAGE_KEY,
          encodeAssetWatchlist(decoded.assets),
        );
      }
    } catch (error) {
      setStorageError(
        error instanceof Error
          ? error.message
          : 'Unable to load the local asset watchlist.',
      );
    } finally {
      setIsLoaded(true);
    }
  }, []);

  const persist = useCallback((next: WatchableAsset[]): boolean => {
    try {
      window.localStorage.setItem(
        ASSET_WATCHLIST_STORAGE_KEY,
        encodeAssetWatchlist(next),
      );
      assetsRef.current = next;
      setAssets(next);
      setStorageError(null);
      setRecoveryNotice(null);
      return true;
    } catch (error) {
      setStorageError(
        error instanceof Error
          ? error.message
          : 'Unable to save the local asset watchlist.',
      );
      return false;
    }
  }, []);

  const addAsset = useCallback(
    (asset: WatchableAsset): AddAssetResult => {
      const id = getAssetWatchlistId(asset);
      const current = assetsRef.current;
      if (current.some((item) => getAssetWatchlistId(item) === id)) {
        return 'already-pinned';
      }
      if (current.length >= MAX_PINNED_ASSETS) return 'limit-reached';
      return persist([...current, asset]) ? 'added' : 'storage-error';
    },
    [persist],
  );

  const removeAsset = useCallback(
    (id: string): boolean =>
      persist(
        assetsRef.current.filter((asset) => getAssetWatchlistId(asset) !== id),
      ),
    [persist],
  );

  const moveAsset = useCallback(
    (id: string, direction: 'up' | 'down'): boolean => {
      const current = assetsRef.current;
      const index = current.findIndex(
        (asset) => getAssetWatchlistId(asset) === id,
      );
      const target = direction === 'up' ? index - 1 : index + 1;
      if (index < 0 || target < 0 || target >= current.length) return false;
      const reordered = [...current];
      [reordered[index], reordered[target]] = [
        reordered[target],
        reordered[index],
      ];
      return persist(reordered);
    },
    [persist],
  );

  return {
    assets,
    isLoaded,
    storageError,
    recoveryNotice,
    addAsset,
    removeAsset,
    moveAsset,
  };
}
